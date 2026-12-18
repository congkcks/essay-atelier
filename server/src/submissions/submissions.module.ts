import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Optional,
  Param,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { and, desc, eq, or, sql } from "drizzle-orm";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { LocalDatasetService } from "../dataset/local-dataset.service";
import { DatabaseService } from "../db/database.service";
import { submissions, writingPrompts } from "../db/schema";

@Injectable()
export class SubmissionsService {
  constructor(
    private readonly dbService: DatabaseService,
    @Optional() private readonly localDataset?: LocalDatasetService,
  ) {}

  async listForUser(
    userId: string,
    params: { promptId?: string; status?: string; page?: number; limit?: number },
  ) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(50, Math.max(1, params.limit ?? 15));
    if (!this.dbService.isConfigured) {
      return { items: [], pagination: { page, limit, total: 0, totalPages: 1 } };
    }
    const offset = (page - 1) * limit;

    const conditions = [eq(submissions.userId, userId)];
    if (params.promptId) conditions.push(eq(submissions.promptId, params.promptId));
    if (params.status) conditions.push(eq(submissions.status, params.status));

    const whereClause = and(...conditions);

    const [totalRow, rows] = await Promise.all([
      this.dbService.db
        .select({ total: sql<number>`count(*)::int` })
        .from(submissions)
        .where(whereClause),
      this.dbService.db
        .select({
          id: submissions.id,
          promptId: submissions.promptId,
          customPrompt: submissions.customPrompt,
          versionNumber: submissions.versionNumber,
          wordCount: submissions.wordCount,
          durationSeconds: submissions.durationSeconds,
          gradingMode: submissions.gradingMode,
          status: submissions.status,
          overallBand: submissions.overallBand,
          taskScore: submissions.taskScore,
          coherenceScore: submissions.coherenceScore,
          lexicalScore: submissions.lexicalScore,
          grammarScore: submissions.grammarScore,
          cacheHit: submissions.cacheHit,
          createdAt: submissions.createdAt,
          gradedAt: submissions.gradedAt,
          task: writingPrompts.task,
          topic: writingPrompts.topic,
          questionType: writingPrompts.questionType,
          promptText: writingPrompts.prompt,
        })
        .from(submissions)
        .leftJoin(writingPrompts, eq(submissions.promptId, writingPrompts.id))
        .where(whereClause)
        .orderBy(desc(submissions.createdAt))
        .limit(limit)
        .offset(offset),
    ]);

    const enriched = await Promise.all(
      rows.map(async (r) => {
        const local = this.localDataset
          ? await this.localDataset.getTopicById(r.promptId).catch(() => null)
          : null;
        const custom = (r.customPrompt ?? null) as {
          title?: string;
          prompt?: string;
          task?: number;
          topic?: string;
          questionType?: string;
        } | null;
        return {
          id: r.id,
          promptId: r.promptId,
          versionNumber: r.versionNumber,
          wordCount: r.wordCount,
          durationSeconds: r.durationSeconds,
          gradingMode: r.gradingMode,
          status: r.status,
          cacheHit: r.cacheHit,
          createdAt: r.createdAt,
          gradedAt: r.gradedAt,
          task: local?.task ?? custom?.task ?? r.task ?? 2,
          topic: local?.title ?? local?.category ?? custom?.title ?? custom?.topic ?? r.topic ?? "Free Writing",
          questionType: local?.questionType ?? custom?.questionType ?? r.questionType ?? "free",
          promptText: local?.prompt ?? custom?.prompt ?? r.promptText ?? "",
          overallBand: r.overallBand ? Number(r.overallBand) : null,
          taskScore: r.taskScore ? Number(r.taskScore) : null,
          coherenceScore: r.coherenceScore ? Number(r.coherenceScore) : null,
          lexicalScore: r.lexicalScore ? Number(r.lexicalScore) : null,
          grammarScore: r.grammarScore ? Number(r.grammarScore) : null,
        };
      }),
    );

    return {
      items: enriched,
      pagination: {
        page,
        limit,
        total: totalRow[0]?.total ?? 0,
        totalPages: Math.max(1, Math.ceil((totalRow[0]?.total ?? 0) / limit)),
      },
    };
  }

  async getById(id: string, userId: string) {
    const [row] = await this.dbService.db
      .select()
      .from(submissions)
      .where(eq(submissions.id, id))
      .limit(1);

    if (!row) throw new NotFoundException("Không tìm thấy bài nộp.");
    if (row.userId !== userId) throw new ForbiddenException("Bạn không có quyền xem bài viết này.");

    const [prompt, revisions] = await Promise.all([
      this.dbService.db
        .select()
        .from(writingPrompts)
        .where(eq(writingPrompts.id, row.promptId))
        .limit(1),
      this.dbService.db
        .select({
          id: submissions.id,
          versionNumber: submissions.versionNumber,
          overallBand: submissions.overallBand,
          wordCount: submissions.wordCount,
          gradingMode: submissions.gradingMode,
          status: submissions.status,
          createdAt: submissions.createdAt,
        })
        .from(submissions)
        .where(
          and(
            eq(submissions.userId, userId),
            eq(submissions.promptId, row.promptId),
            or(
              eq(submissions.id, row.id),
              eq(submissions.parentSubmissionId, row.id),
              row.parentSubmissionId ? eq(submissions.id, row.parentSubmissionId) : undefined,
            ),
          ),
        )
        .orderBy(desc(submissions.versionNumber))
        .limit(10),
    ]);

    const localPrompt = this.localDataset
      ? await this.localDataset.getTopicById(row.promptId).catch(() => null)
      : null;
    const customPromptData = (row.customPrompt ?? null) as {
      title?: string;
      prompt?: string;
      task?: number;
      examModule?: string;
      questionType?: string;
      topic?: string;
      minWords?: number;
    } | null;

    const resolvedPrompt = localPrompt
      ? {
          ...localPrompt,
          topic: localPrompt.category,
          cefrLevel: localPrompt.level ?? "B2",
        }
      : customPromptData
        ? {
            id: row.promptId,
            title: customPromptData.title ?? "Bài viết tự do",
            task: customPromptData.task ?? 2,
            examModule: customPromptData.examModule ?? "academic_or_general",
            topic: customPromptData.topic ?? "free-writing",
            questionType: customPromptData.questionType ?? "free",
            cefrLevel: "B2",
            prompt: customPromptData.prompt ?? "",
            minWords: customPromptData.minWords ?? 150,
            timeLimitMinutes: customPromptData.task === 1 ? 20 : 40,
            figure: null,
            bulletPoints: null,
          }
        : (prompt[0] ?? null);

    return {
      submission: {
        ...row,
        overallBand: row.overallBand ? Number(row.overallBand) : null,
        taskScore: row.taskScore ? Number(row.taskScore) : null,
        coherenceScore: row.coherenceScore ? Number(row.coherenceScore) : null,
        lexicalScore: row.lexicalScore ? Number(row.lexicalScore) : null,
        grammarScore: row.grammarScore ? Number(row.grammarScore) : null,
      },
      prompt: resolvedPrompt,
      revisions: revisions.map((rv) => ({
        ...rv,
        overallBand: rv.overallBand ? Number(rv.overallBand) : null,
      })),
    };
  }

  async deleteForUser(id: string, userId: string) {
    const [row] = await this.dbService.db
      .select({ id: submissions.id, userId: submissions.userId })
      .from(submissions)
      .where(eq(submissions.id, id))
      .limit(1);

    if (!row) throw new NotFoundException("Không tìm thấy bài nộp.");
    if (row.userId !== userId) throw new ForbiddenException("Không có quyền xóa.");

    await this.dbService.db.delete(submissions).where(eq(submissions.id, id));
    return { ok: true };
  }
}

@Controller("submissions")
@UseGuards(JwtAuthGuard)
export class SubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  @Get()
  list(
    @Req() req: AuthenticatedRequest,
    @Query("promptId") promptId?: string,
    @Query("status") status?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.submissionsService.listForUser(req.user!.id, {
      promptId,
      status,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 15,
    });
  }

  @Get(":id")
  getOne(@Req() req: AuthenticatedRequest, @Param("id") id: string) {
    return this.submissionsService.getById(id, req.user!.id);
  }

  @Delete(":id")
  remove(@Req() req: AuthenticatedRequest, @Param("id") id: string) {
    return this.submissionsService.deleteForUser(id, req.user!.id);
  }
}

@Module({
  controllers: [SubmissionsController],
  providers: [SubmissionsService],
  exports: [SubmissionsService],
})
export class SubmissionsModule {}
