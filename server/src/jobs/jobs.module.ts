import {
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  OnModuleInit,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { DatabaseService } from "../db/database.service";
import { gradingJobs, submissions } from "../db/schema";
import { QuotaService } from "../quota/quota.module";

@Injectable()
export class JobsService implements OnModuleInit {
  private readonly logger = new Logger(JobsService.name);
  readonly workerId = `worker-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

  constructor(
    private readonly dbService: DatabaseService,
    private readonly quotaService: QuotaService,
  ) {}

  async onModuleInit() {
    if (!this.dbService.isConfigured) return;
    void this.recoverExpiredLeases().catch(() => this.logger.warn("Startup lease recovery failed"));
  }

  /**
   * Handles Render Free sleep/restart recovery cleanly:
   * - Pre-dispatch expired jobs (ai_dispatched_at IS NULL) return to pending (if attempts < maxAttempts) or fail & refund quota.
   * - Post-dispatch expired jobs (ai_dispatched_at IS NOT NULL) are marked 'uncertain' to avoid double AI billing.
   */
  private recovery?: Promise<{ recovered: number; uncertain: number }>;
  recoverExpiredLeases() {
    return (this.recovery ??= this.runRecovery().finally(() => {
      this.recovery = undefined;
    }));
  }

  private async runRecovery() {
    if (!this.dbService.isConfigured) return { recovered: 0, uncertain: 0 };
    const now = new Date();
    const expired = await this.dbService.db
      .select()
      .from(gradingJobs)
      .where(and(eq(gradingJobs.status, "processing"), lt(gradingJobs.leaseExpiresAt, now)));

    let recovered = 0;
    let uncertain = 0;

    for (const job of expired) {
      if (job.aiDispatchedAt) {
        await this.dbService.db
          .update(gradingJobs)
          .set({
            status: "uncertain",
            errorCode: "LEASE_EXPIRED_POST_DISPATCH",
            errorMessage:
              "Máy chủ khởi động lại trong lúc đang chờ phản hồi từ AI. Vui lòng kiểm tra lịch sử hoặc bấm thử lại nếu chưa có kết quả.",
            updatedAt: now,
            completedAt: now,
          })
          .where(eq(gradingJobs.id, job.id));

        await this.dbService.db
          .update(submissions)
          .set({ status: "uncertain" })
          .where(eq(submissions.id, job.submissionId));

        if (job.quotaReserved) {
          await this.quotaService.releaseQuota(
            job.userId,
            job.createdAt.toISOString().slice(0, 10),
          );
        }
        uncertain++;
      } else if (job.attempts < job.maxAttempts) {
        await this.dbService.db
          .update(gradingJobs)
          .set({
            status: "pending",
            leaseOwner: null,
            leaseExpiresAt: null,
            updatedAt: now,
          })
          .where(eq(gradingJobs.id, job.id));
        recovered++;
      } else {
        await this.dbService.db
          .update(gradingJobs)
          .set({
            status: "failed",
            errorCode: "MAX_ATTEMPTS_EXCEEDED",
            errorMessage: "Quá số lần thử xử lý cho phép.",
            updatedAt: now,
            completedAt: now,
          })
          .where(eq(gradingJobs.id, job.id));

        await this.dbService.db
          .update(submissions)
          .set({ status: "failed" })
          .where(eq(submissions.id, job.submissionId));

        if (job.quotaReserved) {
          await this.quotaService.releaseQuota(
            job.userId,
            job.createdAt.toISOString().slice(0, 10),
          );
        }
      }
    }

    if (recovered > 0 || uncertain > 0) {
      this.logger.warn(`Lease recovery: recovered=${recovered}, uncertain=${uncertain}`);
    }
    return { recovered, uncertain };
  }

  async claimJobById(jobId: string, leaseSeconds = 45) {
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + leaseSeconds * 1000);
    const [claimed] = await this.dbService.db
      .update(gradingJobs)
      .set({
        status: "processing",
        attempts: sql`${gradingJobs.attempts} + 1`,
        leaseOwner: this.workerId,
        leaseExpiresAt,
        updatedAt: now,
      })
      .where(and(eq(gradingJobs.id, jobId), eq(gradingJobs.status, "pending")))
      .returning();

    return claimed ?? null;
  }

  async getJobForUser(jobId: string, userId: string) {
    const [job] = await this.dbService.db
      .select()
      .from(gradingJobs)
      .where(eq(gradingJobs.id, jobId))
      .limit(1);

    if (!job) throw new NotFoundException("Không tìm thấy tác vụ chấm bài.");
    if (job.userId !== userId) throw new ForbiddenException("Bạn không có quyền xem tác vụ này.");

    const [sub] = await this.dbService.db
      .select()
      .from(submissions)
      .where(eq(submissions.id, job.submissionId))
      .limit(1);

    return { job, submission: sub ?? null };
  }

  async getActiveJobsForUser(userId: string, promptId?: string) {
    await this.recoverExpiredLeases();
    const rows = await this.dbService.db
      .select({
        job: gradingJobs,
        promptId: submissions.promptId,
      })
      .from(gradingJobs)
      .innerJoin(submissions, eq(gradingJobs.submissionId, submissions.id))
      .where(
        and(
          eq(gradingJobs.userId, userId),
          inArray(gradingJobs.status, ["pending", "processing"]),
          promptId ? eq(submissions.promptId, promptId) : undefined,
        ),
      )
      .orderBy(desc(gradingJobs.createdAt))
      .limit(5);

    return { items: rows.map((r) => ({ ...r.job, promptId: r.promptId })) };
  }

  async cancelJob(jobId: string, userId: string) {
    const [job] = await this.dbService.db
      .select()
      .from(gradingJobs)
      .where(eq(gradingJobs.id, jobId))
      .limit(1);

    if (!job) throw new NotFoundException("Không tìm thấy tác vụ.");
    if (job.userId !== userId) throw new ForbiddenException("Không có quyền thao tác.");
    if (job.status !== "pending") {
      return { ok: false, message: "Chỉ có thể hủy tác vụ đang chờ xử lý." };
    }

    const now = new Date();
    const [cancelled] = await this.dbService.db
      .update(gradingJobs)
      .set({ status: "cancelled", updatedAt: now, completedAt: now })
      .where(and(eq(gradingJobs.id, jobId), eq(gradingJobs.status, "pending")))
      .returning();

    if (cancelled && cancelled.quotaReserved) {
      await this.quotaService.releaseQuota(userId, cancelled.createdAt.toISOString().slice(0, 10));
    }
    return { ok: Boolean(cancelled), job: cancelled ?? job };
  }
}

@Controller("jobs")
@UseGuards(JwtAuthGuard)
export class JobsController {
  constructor(private readonly jobsService: JobsService) {}

  @Get("active")
  getActive(@Req() req: AuthenticatedRequest, @Query("promptId") promptId?: string) {
    return this.jobsService.getActiveJobsForUser(req.user!.id, promptId);
  }

  @Get(":id")
  getOne(@Req() req: AuthenticatedRequest, @Param("id") id: string) {
    return this.jobsService.getJobForUser(id, req.user!.id);
  }

  @Post(":id/cancel")
  cancel(@Req() req: AuthenticatedRequest, @Param("id") id: string) {
    return this.jobsService.cancelJob(id, req.user!.id);
  }
}

@Module({
  controllers: [JobsController],
  providers: [JobsService],
  exports: [JobsService],
})
export class JobsModule {}
