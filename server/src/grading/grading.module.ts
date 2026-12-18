import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Optional,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { IsIn, IsNumber, IsObject, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { and, desc, eq, ilike, sql } from "drizzle-orm";
import type { Response } from "express";
import { clampBand, overallBand } from "../common/scoring.util";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { AiProviderError, AiProviderService } from "../ai-provider/ai-provider.service";
import {
  aiDeepGradeSchema,
  aiExplainSchema,
  aiFastGradeSchema,
  aiSampleSchema,
  buildDeepGradePrompt,
  buildExplainErrorPrompt,
  buildFastGradePrompt,
  buildSampleEssayPrompt,
  summarizePromptContext,
} from "../ai-provider/prompt-builder";
import {
  CacheService,
  computeGradingCacheKey,
  normalizeContentForHash,
  sha256Hex,
} from "../cache/cache.module";
import { loadConfig } from "../config/env";
import { DatabaseService } from "../db/database.service";
import {
  errorPatterns,
  gradingJobs,
  sampleEssays,
  submissions,
  users,
  writingPrompts,
} from "../db/schema";
import { JobsModule, JobsService } from "../jobs/jobs.module";
import { QuotaService } from "../quota/quota.module";
import { TopicsModule } from "../topics/topics.module";
import { TopicsService } from "../topics/topics.service";
import { WritingModule, WritingService } from "../writing/writing.module";
import { validateSubmissionInput } from "../writing/local-analyzer";
import { verifyAndLocateErrors } from "./highlight.util";

class SubmitGradingDto {
  @IsString()
  promptId!: string;

  @IsString()
  @MaxLength(30000)
  content!: string;

  @IsOptional()
  @IsIn(["local", "fast", "deep"])
  mode?: "local" | "fast" | "deep";

  @IsOptional()
  @IsNumber()
  @Min(0)
  durationSeconds?: number;

  @IsOptional()
  @IsString()
  parentSubmissionId?: string;

  @IsOptional()
  @IsObject()
  customPrompt?: {
    title?: string;
    prompt: string;
    task?: number;
    examModule?: string;
    questionType?: string;
    topic?: string;
    minWords?: number;
  };
}

class ExplainErrorDto {
  @IsIn(["G", "V", "C", "T"])
  code!: "G" | "V" | "C" | "T";

  @IsString()
  @MaxLength(200)
  original!: string;

  @IsString()
  @MaxLength(220)
  correction!: string;

  @IsString()
  @MaxLength(700)
  sentenceContext!: string;

  @IsOptional()
  @IsString()
  existingNote?: string;
}

class VerifyRevisionDto {
  @IsString()
  parentSubmissionId!: string;

  @IsString()
  @MaxLength(30000)
  newContent!: string;

  @IsOptional()
  @IsString()
  errorOriginal?: string;

  @IsOptional()
  @IsString()
  suggestedCorrection?: string;

  @IsOptional()
  @IsString()
  editedSentence?: string;
}

class SampleEssayDto {
  @IsString()
  promptId!: string;

  @IsOptional()
  @IsNumber()
  @Min(5)
  @Max(9)
  targetBand?: number;

  @IsOptional()
  @IsObject()
  customPrompt?: {
    title?: string;
    prompt: string;
    task?: number;
    examModule?: string;
    questionType?: string;
    topic?: string;
    minWords?: number;
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toClientSubmission(row: typeof submissions.$inferSelect | undefined) {
  if (!row) return null;
  return {
    ...row,
    overallBand: row.overallBand ? Number(row.overallBand) : null,
    taskScore: row.taskScore ? Number(row.taskScore) : null,
    coherenceScore: row.coherenceScore ? Number(row.coherenceScore) : null,
    lexicalScore: row.lexicalScore ? Number(row.lexicalScore) : null,
    grammarScore: row.grammarScore ? Number(row.grammarScore) : null,
  };
}

function tryExtractEarlyScores(partialJson: string): {
  tr: number;
  cc: number;
  lr: number;
  gra: number;
  overall: number;
  isPreliminary: true;
} | null {
  const blockMatch = partialJson.match(/"scores"\s*:\s*\{([^}]*)\}/);
  if (!blockMatch?.[1]) return null;
  const inner = blockMatch[1];
  const pick = (key: string): number | null => {
    const m = inner.match(new RegExp(`"${key}"\\s*:\\s*(\\d+(?:\\.\\d+)?)`));
    if (!m?.[1]) return null;
    const n = Number.parseFloat(m[1]);
    if (!Number.isFinite(n) || n < 0 || n > 9) return null;
    return clampBand(n);
  };
  const tr = pick("tr");
  const cc = pick("cc");
  const lr = pick("lr");
  const gra = pick("gra");
  if (tr === null || cc === null || lr === null || gra === null) return null;
  return { tr, cc, lr, gra, overall: overallBand([tr, cc, lr, gra]), isPreliminary: true };
}

@Injectable()
export class GradingService {
  private readonly logger = new Logger(GradingService.name);
  private readonly sampleEssayCache = new Map<
    string,
    {
      expiresAt: number;
      value: {
        source: string;
        sample: {
          id: string;
          essay: string;
          wordCount: number;
          criterionMean: number | null;
          scoreOrigin: string;
          humanVerified: boolean;
          license: string;
        };
      };
    }
  >();

  constructor(
    private readonly dbService: DatabaseService,
    private readonly aiProvider: AiProviderService,
    private readonly cacheService: CacheService,
    private readonly quotaService: QuotaService,
    private readonly jobsService: JobsService,
    private readonly writingService: WritingService,
    @Optional() private readonly topicsService?: TopicsService,
  ) {}

  private async resolvePromptRow(
    promptId: string,
    customPrompt?: SubmitGradingDto["customPrompt"],
  ): Promise<typeof writingPrompts.$inferSelect> {
    if (this.topicsService) {
      return (await this.topicsService.ensurePromptInDb(
        promptId,
        customPrompt,
      )) as typeof writingPrompts.$inferSelect;
    }

    const [existing] = await this.dbService.db
      .select()
      .from(writingPrompts)
      .where(eq(writingPrompts.id, promptId))
      .limit(1);
    if (existing) return existing;

    throw new NotFoundException("Không tìm thấy đề bài.");
  }

  private async prepareSubmissionContext(userId: string, dto: SubmitGradingDto) {
    const mode = dto.mode ?? "fast";
    const settings = await this.quotaService.getRuntimeSettings();
    const cfg = loadConfig();

    // Branch 1: Fast deterministic input validation (0 AI calls, 0 DB calls)
    const validation = validateSubmissionInput(dto.content, settings.minWords, settings.maxWords);
    if (!validation.valid) {
      throw new BadRequestException({
        code: validation.errorCode,
        message: validation.message,
        wordCount: validation.wordCount,
      });
    }

    const normalizedContent = normalizeContentForHash(dto.content);
    const contentSha256 = sha256Hex(normalizedContent);
    const rawParentId = dto.parentSubmissionId?.trim();
    const validParentId = rawParentId && UUID_REGEX.test(rawParentId) ? rawParentId : null;
    const cachedCefr = this.cacheService.getCachedUserCefr?.(userId) ?? null;

    // Local dataset lookup + RAM local analysis execute in <5ms (0 DB roundtrips when CEFR cached)
    const [prompt, userRows, parentRows, localAnalysis] = await Promise.all([
      this.resolvePromptRow(dto.promptId, dto.customPrompt),
      cachedCefr
        ? Promise.resolve([{ cefrLevel: cachedCefr }])
        : this.dbService.db
            .select({ cefrLevel: users.cefrLevel })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1),
      validParentId
        ? this.dbService.db
            .select({
              id: submissions.id,
              userId: submissions.userId,
              versionNumber: submissions.versionNumber,
            })
            .from(submissions)
            .where(eq(submissions.id, validParentId))
            .limit(1)
        : Promise.resolve([]),
      this.writingService.analyzeLocal(normalizedContent),
    ]);

    const cefrLevel = userRows[0]?.cefrLevel ?? "B1";
    if (!cachedCefr) {
      this.cacheService.setCachedUserCefr?.(userId, cefrLevel);
    }
    const parent = parentRows[0];
    const versionNumber = parent && parent.userId === userId ? parent.versionNumber + 1 : 1;

    return {
      mode,
      settings,
      cfg,
      validation,
      normalizedContent,
      contentSha256,
      validParentId: parent && parent.userId === userId ? validParentId : null,
      prompt,
      cefrLevel,
      versionNumber,
      localAnalysis,
    };
  }

  private assertModeEnabled(
    mode: "fast" | "deep",
    settings: Awaited<ReturnType<QuotaService["getRuntimeSettings"]>>,
  ) {
    if (!settings.aiEnabled) {
      throw new HttpException(
        {
          code: "AI_DISABLED",
          message:
            "Chức năng chấm AI hiện đang tạm bảo trì. Bạn vẫn có thể viết bài, kiểm tra cục bộ và luyện tập miễn phí.",
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (mode === "fast" && !settings.fastModeEnabled) {
      throw new HttpException(
        { code: "MODE_DISABLED", message: "Chế độ chấm nhanh đang tạm khóa." },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (mode === "deep" && !settings.deepModeEnabled) {
      throw new HttpException(
        { code: "MODE_DISABLED", message: "Chế độ phân tích chuyên sâu đang tạm khóa." },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  /**
   * Executes single-roundtrip atomic PostgreSQL admission (dedup + budget + quota + submission + job)
   * when backed by real Postgres pool, or falls back cleanly to Drizzle calls in mocked unit tests.
   */
  private async admitAndCreateGradingJob(params: {
    userId: string;
    promptId: string;
    promptVersion: number;
    customPrompt?: SubmitGradingDto["customPrompt"];
    validParentId: string | null;
    versionNumber: number;
    normalizedContent: string;
    contentSha256: string;
    wordCount: number;
    durationSeconds: number;
    mode: "fast" | "deep";
    localAnalysis: unknown;
    modelToUse: string;
    rubricVersion: string;
    promptTemplateVersion: string;
    idempotencyKey: string;
    cacheKey: string;
    initialStatus: "pending" | "processing";
    settings: Awaited<ReturnType<QuotaService["getRuntimeSettings"]>>;
  }): Promise<
    | { deduplicated: true; jobId: string; submissionId: string; status: string }
    | { deduplicated: false; jobId: string; submissionId: string; quotaDate: string }
  > {
    this.assertModeEnabled(params.mode, params.settings);
    const quotaDate =
      this.quotaService.todayDateUtc?.() ?? new Date().toISOString().slice(0, 10);

    if (this.dbService.hasRealPool) {
      const customPromptJson = params.customPrompt ? JSON.stringify(params.customPrompt) : null;
      const localAnalysisJson = JSON.stringify(params.localAnalysis ?? {});
      const rows = await this.dbService.db.execute(sql`
        SELECT outcome, job_id, submission_id, job_status, quota_limit
        FROM public.reserve_and_create_grading_job(
          ${params.userId}::uuid,
          ${params.promptId},
          ${params.promptVersion}::integer,
          ${customPromptJson}::jsonb,
          ${params.validParentId}::uuid,
          ${params.versionNumber}::integer,
          ${params.normalizedContent},
          ${params.contentSha256},
          ${params.wordCount}::integer,
          ${Math.round(params.durationSeconds)}::integer,
          ${params.mode},
          ${localAnalysisJson}::jsonb,
          ${params.modelToUse},
          ${params.rubricVersion},
          ${params.promptTemplateVersion},
          ${params.idempotencyKey},
          ${params.cacheKey},
          ${quotaDate},
          ${params.settings.dailyGlobalTokenBudget}::integer,
          ${params.settings.monthlyGlobalTokenBudget}::integer,
          ${params.settings.defaultDailyQuota}::integer,
          ${params.initialStatus}
        )
      `);
      const res = rows[0] as {
        outcome?: string;
        job_id?: string | null;
        submission_id?: string | null;
        job_status?: string | null;
        quota_limit?: number | null;
      } | undefined;

      const outcome = res?.outcome;
      if (outcome === "DEDUPLICATED" && res?.job_id && res?.submission_id) {
        return {
          deduplicated: true,
          jobId: String(res.job_id),
          submissionId: String(res.submission_id),
          status: String(res.job_status ?? "processing"),
        };
      }
      if (outcome === "TOO_MANY_CONCURRENT") {
        throw new HttpException(
          {
            code: "TOO_MANY_CONCURRENT_JOBS",
            message:
              "Bạn đang có bài viết đang được chấm. Vui lòng đợi hoàn tất trước khi gửi bài mới.",
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (outcome === "GLOBAL_DAILY_BUDGET") {
        throw new HttpException(
          {
            code: "GLOBAL_DAILY_BUDGET",
            message:
              "Hệ thống đã đạt giới hạn ngân sách token AI trong ngày. Bạn vẫn có thể dùng kiểm tra cục bộ và luyện tập.",
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (outcome === "GLOBAL_MONTHLY_BUDGET") {
        throw new HttpException(
          {
            code: "GLOBAL_MONTHLY_BUDGET",
            message: "Hệ thống đã đạt giới hạn ngân sách token AI trong tháng.",
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (outcome === "USER_QUOTA_EXCEEDED") {
        const limit = res?.quota_limit ?? params.settings.defaultDailyQuota;
        throw new HttpException(
          {
            code: "USER_QUOTA_EXCEEDED",
            message: `Bạn đã dùng hết ${limit} lượt chấm AI hôm nay. Bạn vẫn có thể viết bài, xem lịch sử và kiểm tra lỗi cục bộ.`,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (outcome === "CREATED" && res?.job_id && res?.submission_id) {
        return {
          deduplicated: false,
          jobId: String(res.job_id),
          submissionId: String(res.submission_id),
          quotaDate,
        };
      }
    }

    // Fallback Drizzle path for unit tests without real PostgreSQL functions
    const [existingJob] = await this.dbService.db
      .select()
      .from(gradingJobs)
      .where(and(eq(gradingJobs.userId, params.userId), eq(gradingJobs.idempotencyKey, params.idempotencyKey)))
      .orderBy(desc(gradingJobs.createdAt))
      .limit(1);

    if (existingJob && (existingJob.status === "pending" || existingJob.status === "processing")) {
      return {
        deduplicated: true,
        jobId: existingJob.id,
        submissionId: existingJob.submissionId,
        status: existingJob.status,
      };
    }

    const reservedDate = await this.quotaService.reserveQuota(params.userId, params.mode);
    try {
      const created = await this.dbService.db.transaction(async (tx) => {
        const [sub] = await tx
          .insert(submissions)
          .values({
            userId: params.userId,
            promptId: params.promptId,
            promptVersion: params.promptVersion,
            customPrompt: params.customPrompt ?? null,
            parentSubmissionId: params.validParentId,
            versionNumber: params.versionNumber,
            content: params.normalizedContent,
            contentSha256: params.contentSha256,
            wordCount: params.wordCount,
            durationSeconds: Math.round(params.durationSeconds),
            gradingMode: params.mode,
            status: params.initialStatus,
            localAnalysis: params.localAnalysis,
            modelUsed: params.modelToUse,
            rubricVersion: params.rubricVersion,
            promptTemplateVersion: params.promptTemplateVersion,
          })
          .returning();

        const [job] = await tx
          .insert(gradingJobs)
          .values({
            userId: params.userId,
            submissionId: sub!.id,
            idempotencyKey: params.idempotencyKey,
            cacheKey: params.cacheKey,
            mode: params.mode,
            status: params.initialStatus,
            quotaReserved: true,
            ...(params.initialStatus === "processing" ? { aiDispatchedAt: new Date() } : {}),
          })
          .returning();

        return { sub: sub!, job: job! };
      });
      return {
        deduplicated: false,
        jobId: created.job.id,
        submissionId: created.sub.id,
        quotaDate: reservedDate,
      };
    } catch (err) {
      await this.quotaService.releaseQuota(params.userId, reservedDate);
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === "23505") {
        const [raceJob] = await this.dbService.db
          .select()
          .from(gradingJobs)
          .where(
            and(eq(gradingJobs.userId, params.userId), eq(gradingJobs.idempotencyKey, params.idempotencyKey)),
          )
          .orderBy(desc(gradingJobs.createdAt))
          .limit(1);
        if (raceJob) {
          return {
            deduplicated: true,
            jobId: raceJob.id,
            submissionId: raceJob.submissionId,
            status: raceJob.status,
          };
        }
      }
      throw err;
    }
  }

  async submitForGrading(userId: string, dto: SubmitGradingDto) {
    const ctx = await this.prepareSubmissionContext(userId, dto);
    const {
      mode,
      settings,
      cfg,
      validation,
      normalizedContent,
      contentSha256,
      validParentId,
      prompt,
      cefrLevel,
      versionNumber,
      localAnalysis,
    } = ctx;

    // Local-only mode (free unlimited fallback)
    if (mode === "local") {
      const [sub] = await this.dbService.db
        .insert(submissions)
        .values({
          userId,
          promptId: prompt.id,
          promptVersion: prompt.version ?? 1,
          customPrompt: dto.customPrompt ?? null,
          parentSubmissionId: validParentId,
          versionNumber,
          content: normalizedContent,
          contentSha256,
          wordCount: validation.wordCount,
          durationSeconds: Math.round(dto.durationSeconds ?? 0),
          gradingMode: "local",
          status: "completed",
          localAnalysis,
          aiFeedback: null,
          cacheHit: false,
          rubricVersion: cfg.rubricVersion,
          promptTemplateVersion: cfg.promptTemplateVersion,
          gradedAt: new Date(),
        })
        .returning();

      return {
        mode: "local",
        cacheHit: false,
        deduplicated: false,
        submission: sub,
        localAnalysis,
      };
    }

    const modelToUse = mode === "deep" ? cfg.aiDeepModel : cfg.aiModel;
    const cacheKey = computeGradingCacheKey({
      userId,
      promptId: prompt.id,
      promptVersion: prompt.version ?? 1,
      cefrLevel,
      mode,
      rubricVersion: cfg.rubricVersion,
      promptTemplateVersion: cfg.promptTemplateVersion,
      model: modelToUse,
      contentSha256,
    });
    const idempotencyKey = sha256Hex(`${userId}|${prompt.id}|${mode}|${contentSha256}`);

    // Tier 1 (L1 Memory LRU) -> Tier 2 (L2 PostgreSQL submissions); 0 quota queries on hit!
    const l1Hit = this.cacheService.getL1Cache?.(cacheKey, userId) ?? null;
    const cached =
      l1Hit ??
      (await (this.cacheService.getL2SubmissionCache
        ? this.cacheService.getL2SubmissionCache(cacheKey, userId, {
            promptId: prompt.id,
            contentSha256,
            gradingMode: mode,
            rubricVersion: cfg.rubricVersion,
            promptTemplateVersion: cfg.promptTemplateVersion,
          })
        : this.cacheService.getGradingCache(cacheKey, userId, {
            promptId: prompt.id,
            contentSha256,
            gradingMode: mode,
            rubricVersion: cfg.rubricVersion,
            promptTemplateVersion: cfg.promptTemplateVersion,
          })));

    if (cached) {
      const sub =
        cached.existingSubmission ??
        (
          await this.dbService.db
            .insert(submissions)
            .values({
              userId,
              promptId: prompt.id,
              promptVersion: prompt.version ?? 1,
              customPrompt: dto.customPrompt ?? null,
              parentSubmissionId: validParentId,
              versionNumber,
              content: normalizedContent,
              contentSha256,
              wordCount: validation.wordCount,
              durationSeconds: Math.round(dto.durationSeconds ?? 0),
              gradingMode: mode,
              status: "completed",
              overallBand: cached.overallBand,
              taskScore: cached.taskScore,
              coherenceScore: cached.coherenceScore,
              lexicalScore: cached.lexicalScore,
              grammarScore: cached.grammarScore,
              localAnalysis,
              aiFeedback: cached.aiFeedback,
              cacheHit: true,
              modelUsed: cached.model,
              rubricVersion: cached.rubricVersion,
              promptTemplateVersion: cached.promptTemplateVersion,
              gradedAt: new Date(),
            })
            .returning()
        )[0];

      return {
        mode,
        cacheHit: true,
        deduplicated: false,
        submission: sub,
        localAnalysis,
      };
    }

    // Both L1 and L2 missed -> single atomic admission (dedup + budget + quota + submission + job)
    const admitted = await this.admitAndCreateGradingJob({
      userId,
      promptId: prompt.id,
      promptVersion: prompt.version ?? 1,
      customPrompt: dto.customPrompt,
      validParentId,
      versionNumber,
      normalizedContent,
      contentSha256,
      wordCount: validation.wordCount,
      durationSeconds: dto.durationSeconds ?? 0,
      mode,
      localAnalysis,
      modelToUse,
      rubricVersion: cfg.rubricVersion,
      promptTemplateVersion: cfg.promptTemplateVersion,
      idempotencyKey,
      cacheKey,
      initialStatus: "pending",
      settings,
    });

    if (admitted.deduplicated) {
      const [existingSub] = await this.dbService.db
        .select()
        .from(submissions)
        .where(eq(submissions.id, admitted.submissionId))
        .limit(1);

      return {
        mode,
        cacheHit: false,
        deduplicated: true,
        jobId: admitted.jobId,
        submissionId: admitted.submissionId,
        status: admitted.status,
        submission: existingSub ?? null,
        localAnalysis,
      };
    }

    setImmediate(() => {
      void this.processGradingJob(admitted.jobId, admitted.quotaDate);
    });

    return {
      mode,
      cacheHit: false,
      deduplicated: false,
      jobId: admitted.jobId,
      submissionId: admitted.submissionId,
      status: "pending",
      localAnalysis,
    };
  }

  /**
   * Real-time SSE streaming grading flow:
   * Checks L1 -> L2 cache before atomic reservation; emits jobId for disconnect recovery;
   * streams preliminary scores (~1-3s TTFT) without double-billing fallback.
   */
  async streamSubmissionGrading(
    userId: string,
    dto: SubmitGradingDto,
    emit: (event: string, data: unknown) => void,
  ) {
    const t0 = Date.now();
    emit("progress", { stage: "validating", label: "Đang kiểm tra dữ liệu và phân tích cục bộ...", elapsedMs: 0 });

    const ctx = await this.prepareSubmissionContext(userId, dto);
    const {
      mode,
      settings,
      cfg,
      validation,
      normalizedContent,
      contentSha256,
      validParentId,
      prompt,
      cefrLevel,
      versionNumber,
      localAnalysis,
    } = ctx;

    emit("local_analysis", {
      localAnalysis,
      wordCount: validation.wordCount,
      elapsedMs: Date.now() - t0,
    });

    if (mode === "local") {
      const [sub] = await this.dbService.db
        .insert(submissions)
        .values({
          userId,
          promptId: prompt.id,
          promptVersion: prompt.version ?? 1,
          customPrompt: dto.customPrompt ?? null,
          parentSubmissionId: validParentId,
          versionNumber,
          content: normalizedContent,
          contentSha256,
          wordCount: validation.wordCount,
          durationSeconds: Math.round(dto.durationSeconds ?? 0),
          gradingMode: "local",
          status: "completed",
          localAnalysis,
          aiFeedback: null,
          cacheHit: false,
          rubricVersion: cfg.rubricVersion,
          promptTemplateVersion: cfg.promptTemplateVersion,
          gradedAt: new Date(),
        })
        .returning();

      const clientSub = toClientSubmission(sub);
      emit("completed", {
        mode: "local",
        cacheHit: false,
        submission: clientSub,
        prompt,
        revisions: clientSub
          ? [{ id: clientSub.id, versionNumber: clientSub.versionNumber, overallBand: null, gradingMode: "local", createdAt: clientSub.createdAt }]
          : [],
        elapsedMs: Date.now() - t0,
      });
      return;
    }

    const modelToUse = mode === "deep" ? cfg.aiDeepModel : cfg.aiModel;
    const cacheKey = computeGradingCacheKey({
      userId,
      promptId: prompt.id,
      promptVersion: prompt.version ?? 1,
      cefrLevel,
      mode,
      rubricVersion: cfg.rubricVersion,
      promptTemplateVersion: cfg.promptTemplateVersion,
      model: modelToUse,
      contentSha256,
    });
    const idempotencyKey = sha256Hex(`${userId}|${prompt.id}|${mode}|${contentSha256}`);

    // Tier 1 (L1 Memory LRU): instant hit with 0 DB queries & 0 quota queries
    const l1Hit = this.cacheService.getL1Cache?.(cacheKey, userId) ?? null;
    let cached = l1Hit;

    if (!cached) {
      emit("progress", { stage: "checking_cache", label: "Đang kiểm tra L2 cache...", elapsedMs: Date.now() - t0 });
      cached = await (this.cacheService.getL2SubmissionCache
        ? this.cacheService.getL2SubmissionCache(cacheKey, userId, {
            promptId: prompt.id,
            contentSha256,
            gradingMode: mode,
            rubricVersion: cfg.rubricVersion,
            promptTemplateVersion: cfg.promptTemplateVersion,
          })
        : this.cacheService.getGradingCache(cacheKey, userId, {
            promptId: prompt.id,
            contentSha256,
            gradingMode: mode,
            rubricVersion: cfg.rubricVersion,
            promptTemplateVersion: cfg.promptTemplateVersion,
          }));
    }

    if (cached) {
      const sub =
        cached.existingSubmission ??
        (
          await this.dbService.db
            .insert(submissions)
            .values({
              userId,
              promptId: prompt.id,
              promptVersion: prompt.version ?? 1,
              customPrompt: dto.customPrompt ?? null,
              parentSubmissionId: validParentId,
              versionNumber,
              content: normalizedContent,
              contentSha256,
              wordCount: validation.wordCount,
              durationSeconds: Math.round(dto.durationSeconds ?? 0),
              gradingMode: mode,
              status: "completed",
              overallBand: cached.overallBand,
              taskScore: cached.taskScore,
              coherenceScore: cached.coherenceScore,
              lexicalScore: cached.lexicalScore,
              grammarScore: cached.grammarScore,
              localAnalysis,
              aiFeedback: cached.aiFeedback,
              cacheHit: true,
              modelUsed: cached.model,
              rubricVersion: cached.rubricVersion,
              promptTemplateVersion: cached.promptTemplateVersion,
              gradedAt: new Date(),
            })
            .returning()
        )[0];

      const clientSub = toClientSubmission(sub);
      emit("completed", {
        mode,
        cacheHit: true,
        cacheTier: l1Hit ? "L1" : "L2",
        submission: clientSub,
        prompt,
        revisions: clientSub
          ? [{ id: clientSub.id, versionNumber: clientSub.versionNumber, overallBand: clientSub.overallBand, gradingMode: clientSub.gradingMode, createdAt: clientSub.createdAt }]
          : [],
        elapsedMs: Date.now() - t0,
      });
      return;
    }

    emit("progress", { stage: "reserving_quota", label: "Đang cấp phát phiên chấm bài...", elapsedMs: Date.now() - t0 });

    const admitted = await this.admitAndCreateGradingJob({
      userId,
      promptId: prompt.id,
      promptVersion: prompt.version ?? 1,
      customPrompt: dto.customPrompt,
      validParentId,
      versionNumber,
      normalizedContent,
      contentSha256,
      wordCount: validation.wordCount,
      durationSeconds: dto.durationSeconds ?? 0,
      mode,
      localAnalysis,
      modelToUse,
      rubricVersion: cfg.rubricVersion,
      promptTemplateVersion: cfg.promptTemplateVersion,
      idempotencyKey,
      cacheKey,
      initialStatus: "processing",
      settings,
    });

    if (admitted.deduplicated) {
      emit("deduplicated", {
        jobId: admitted.jobId,
        submissionId: admitted.submissionId,
        status: admitted.status,
        elapsedMs: Date.now() - t0,
      });
      return;
    }

    const quotaDate = admitted.quotaDate;
    const createdSub: typeof submissions.$inferSelect = {
      id: admitted.submissionId,
      userId,
      promptId: prompt.id,
      promptVersion: prompt.version ?? 1,
      customPrompt: dto.customPrompt ?? null,
      parentSubmissionId: validParentId,
      versionNumber,
      content: normalizedContent,
      contentSha256,
      wordCount: validation.wordCount,
      durationSeconds: Math.round(dto.durationSeconds ?? 0),
      gradingMode: mode,
      status: "processing",
      overallBand: null,
      taskScore: null,
      coherenceScore: null,
      lexicalScore: null,
      grammarScore: null,
      localAnalysis,
      aiFeedback: null,
      cacheHit: false,
      modelUsed: modelToUse,
      rubricVersion: cfg.rubricVersion,
      promptTemplateVersion: cfg.promptTemplateVersion,
      inputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      latencyMs: 0,
      createdAt: new Date(),
      gradedAt: null,
    };
    const createdJob = {
      id: admitted.jobId,
      userId,
      submissionId: admitted.submissionId,
      idempotencyKey,
      cacheKey,
      mode,
      status: "processing",
      attempts: 1,
      maxAttempts: 2,
      leaseOwner: null,
      leaseExpiresAt: null,
      aiDispatchedAt: new Date(),
      quotaReserved: true,
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      completedAt: null,
    };

    emit("job", {
      jobId: createdJob.id,
      submissionId: createdSub.id,
      status: "processing",
      elapsedMs: Date.now() - t0,
    });
    emit("progress", { stage: "ai_connecting", label: "Đang gửi bài tới giám khảo AI...", elapsedMs: Date.now() - t0 });

    const promptContext = summarizePromptContext(prompt);
    let sentScores = false;
    let firstTokenSignaled = false;

    const handleFirstChunk = (ttftMs: number) => {
      if (firstTokenSignaled) return;
      firstTokenSignaled = true;
      emit("progress", {
        stage: "ai_streaming",
        label: "AI đã bắt đầu phản hồi, đang tổng hợp điểm số...",
        ttftMs,
        elapsedMs: Date.now() - t0,
      });
    };

    const handlePartialText = (accumulatedText: string) => {
      if (sentScores) return;
      const early = tryExtractEarlyScores(accumulatedText);
      if (early) {
        sentScores = true;
        emit("preliminary_scores", {
          scores: early,
          isPreliminary: true,
          elapsedMs: Date.now() - t0,
        });
      }
    };

    try {
      let overall = 0;
      let tr = 0;
      let cc = 0;
      let lr = 0;
      let gra = 0;
      let aiFeedback: unknown;
      let resModel = modelToUse;
      let inTok = 0;
      let outTok = 0;
      let reasonTok = 0;
      let aiLatencyMs = 0;

      if (mode === "deep") {
        const built = buildDeepGradePrompt({ promptContext, cefrLevel, essay: createdSub.content });
        const res = await this.aiProvider.completeJsonStream({
          operation: "deep_grade",
          system: built.system,
          user: built.user,
          schema: aiDeepGradeSchema,
          model: cfg.aiDeepModel,
          maxTokens: settings.deepMaxTokens,
          userId,
          jobId: createdJob.id,
          onFirstChunk: handleFirstChunk,
          onPartialText: handlePartialText,
        });
        tr = clampBand(res.data.scores.tr);
        cc = clampBand(res.data.scores.cc);
        lr = clampBand(res.data.scores.lr);
        gra = clampBand(res.data.scores.gra);
        overall = overallBand([tr, cc, lr, gra]);
        aiFeedback = {
          mode: "deep",
          summary: res.data.summary,
          comments: res.data.comments,
          errors: verifyAndLocateErrors(createdSub.content, res.data.errors),
          tips: res.data.tips,
          strengths: res.data.strengths,
          vocabulary_upgrades: res.data.vocabulary_upgrades,
          paragraph_notes: res.data.paragraph_notes ?? [],
        };
        resModel = res.model;
        inTok = res.inputTokens;
        outTok = res.outputTokens;
        reasonTok = res.reasoningTokens;
        aiLatencyMs = res.latencyMs;
      } else {
        const built = buildFastGradePrompt({ promptContext, cefrLevel, essay: createdSub.content });
        const res = await this.aiProvider.completeJsonStream({
          operation: "fast_grade",
          system: built.system,
          user: built.user,
          schema: aiFastGradeSchema,
          model: cfg.aiModel,
          maxTokens: settings.fastMaxTokens,
          userId,
          jobId: createdJob.id,
          onFirstChunk: handleFirstChunk,
          onPartialText: handlePartialText,
        });
        tr = clampBand(res.data.scores.tr);
        cc = clampBand(res.data.scores.cc);
        lr = clampBand(res.data.scores.lr);
        gra = clampBand(res.data.scores.gra);
        overall = overallBand([tr, cc, lr, gra]);
        aiFeedback = {
          mode: "fast",
          summary: res.data.summary,
          comments: res.data.comments,
          errors: verifyAndLocateErrors(createdSub.content, res.data.errors),
          tips: res.data.tips,
        };
        resModel = res.model;
        inTok = res.inputTokens;
        outTok = res.outputTokens;
        reasonTok = res.reasoningTokens;
        aiLatencyMs = res.latencyMs;
      }

      if (!sentScores) {
        emit("preliminary_scores", {
          scores: { tr, cc, lr, gra, overall, isPreliminary: true },
          isPreliminary: true,
          elapsedMs: Date.now() - t0,
        });
      }

      emit("progress", { stage: "saving", label: "Đang lưu kết quả chấm bài...", elapsedMs: Date.now() - t0 });

      const updatedSub = await this.persistSuccess({
        job: createdJob,
        sub: createdSub,
        quotaDate,
        overall,
        tr,
        cc,
        lr,
        gra,
        aiFeedback,
        modelUsed: resModel,
        inputTokens: inTok,
        outputTokens: outTok,
        reasoningTokens: reasonTok,
        latencyMs: aiLatencyMs,
      });

      const clientSub = toClientSubmission(updatedSub);
      emit("completed", {
        mode,
        cacheHit: false,
        submission: clientSub,
        prompt,
        revisions: clientSub
          ? [{ id: clientSub.id, versionNumber: clientSub.versionNumber, overallBand: clientSub.overallBand, gradingMode: clientSub.gradingMode, createdAt: clientSub.createdAt }]
          : [],
        elapsedMs: Date.now() - t0,
      });
    } catch (err) {
      const aiErr = err instanceof AiProviderError ? err : null;
      const errorCode = aiErr?.code ?? "INTERNAL_ERROR";
      const errorMessage = err instanceof Error ? err.message : "Đã xảy ra lỗi khi chấm bài.";
      const isUncertain = aiErr?.code === "TIMEOUT" && aiErr.dispatched;
      const finalStatus = isUncertain ? "uncertain" : "failed";
      const partialTokens = aiErr?.partialUsage
        ? aiErr.partialUsage.promptTokenCount +
          aiErr.partialUsage.candidatesTokenCount +
          aiErr.partialUsage.thoughtsTokenCount
        : 0;

      await Promise.all([
        this.dbService.db
          .update(gradingJobs)
          .set({
            status: finalStatus,
            errorCode,
            errorMessage,
            updatedAt: new Date(),
            completedAt: new Date(),
          })
          .where(eq(gradingJobs.id, createdJob.id)),
        this.dbService.db
          .update(submissions)
          .set({ status: finalStatus })
          .where(eq(submissions.id, createdSub.id)),
        aiErr && !aiErr.dispatched
          ? this.quotaService.releaseQuota(userId, quotaDate)
          : this.quotaService.commitQuota(userId, quotaDate, partialTokens),
      ]);

      throw err;
    }
  }

  async processGradingJob(jobId: string, quotaDate?: string) {
    const claimed = await this.jobsService.claimJobById(jobId, 45);
    if (!claimed) return;

    const effectiveQuotaDate = quotaDate ?? claimed.createdAt.toISOString().slice(0, 10);
    const settings = await this.quotaService.getRuntimeSettings();
    const cfg = loadConfig();

    try {
      const [subRows, userRows] = await Promise.all([
        this.dbService.db
          .select()
          .from(submissions)
          .where(eq(submissions.id, claimed.submissionId))
          .limit(1),
        this.dbService.db
          .select({ cefrLevel: users.cefrLevel })
          .from(users)
          .where(eq(users.id, claimed.userId))
          .limit(1),
      ]);

      const sub = subRows[0];
      if (!sub) {
        throw new Error("Submission missing");
      }

      const prompt = await this.resolvePromptRow(
        sub.promptId,
        (sub.customPrompt as SubmitGradingDto["customPrompt"] | null) ?? undefined,
      ).catch(() => null);

      const userRow = userRows[0];
      const promptContext = prompt ? summarizePromptContext(prompt) : `Prompt ID: ${sub.promptId}`;

      // Mark aiDispatchedAt + processing status in parallel before calling AI proxy
      await Promise.all([
        this.dbService.db
          .update(gradingJobs)
          .set({ aiDispatchedAt: new Date(), updatedAt: new Date() })
          .where(eq(gradingJobs.id, claimed.id)),
        this.dbService.db
          .update(submissions)
          .set({ status: "processing" })
          .where(eq(submissions.id, sub.id)),
      ]);

      if (claimed.mode === "deep") {
        // Branch 7: On-demand deep grading (streamed internally for faster completion)
        const built = buildDeepGradePrompt({
          promptContext,
          cefrLevel: userRow?.cefrLevel ?? "B1",
          essay: sub.content,
        });

        const res = await this.aiProvider.completeJsonStream({
          operation: "deep_grade",
          system: built.system,
          user: built.user,
          schema: aiDeepGradeSchema,
          model: cfg.aiDeepModel,
          maxTokens: settings.deepMaxTokens,
          userId: claimed.userId,
          jobId: claimed.id,
        });

        const tr = clampBand(res.data.scores.tr);
        const cc = clampBand(res.data.scores.cc);
        const lr = clampBand(res.data.scores.lr);
        const gra = clampBand(res.data.scores.gra);
        const overall = overallBand([tr, cc, lr, gra]);
        const verifiedErrors = verifyAndLocateErrors(sub.content, res.data.errors);

        const aiFeedback = {
          mode: "deep",
          summary: res.data.summary,
          comments: res.data.comments,
          errors: verifiedErrors,
          tips: res.data.tips,
          strengths: res.data.strengths,
          vocabulary_upgrades: res.data.vocabulary_upgrades,
          paragraph_notes: res.data.paragraph_notes ?? [],
        };

        await this.persistSuccess({
          job: claimed,
          sub,
          quotaDate: effectiveQuotaDate,
          overall,
          tr,
          cc,
          lr,
          gra,
          aiFeedback,
          modelUsed: res.model,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
          reasoningTokens: res.reasoningTokens,
          latencyMs: res.latencyMs,
        });
      } else {
        // Branch 6: Fast AI grading (streamed internally for faster completion)
        const built = buildFastGradePrompt({
          promptContext,
          cefrLevel: userRow?.cefrLevel ?? "B1",
          essay: sub.content,
        });

        const res = await this.aiProvider.completeJsonStream({
          operation: "fast_grade",
          system: built.system,
          user: built.user,
          schema: aiFastGradeSchema,
          model: cfg.aiModel,
          maxTokens: settings.fastMaxTokens,
          userId: claimed.userId,
          jobId: claimed.id,
        });

        const tr = clampBand(res.data.scores.tr);
        const cc = clampBand(res.data.scores.cc);
        const lr = clampBand(res.data.scores.lr);
        const gra = clampBand(res.data.scores.gra);
        const overall = overallBand([tr, cc, lr, gra]);
        const verifiedErrors = verifyAndLocateErrors(sub.content, res.data.errors);

        const aiFeedback = {
          mode: "fast",
          summary: res.data.summary,
          comments: res.data.comments,
          errors: verifiedErrors,
          tips: res.data.tips,
        };

        await this.persistSuccess({
          job: claimed,
          sub,
          quotaDate: effectiveQuotaDate,
          overall,
          tr,
          cc,
          lr,
          gra,
          aiFeedback,
          modelUsed: res.model,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
          reasoningTokens: res.reasoningTokens,
          latencyMs: res.latencyMs,
        });
      }
    } catch (err) {
      const aiErr = err instanceof AiProviderError ? err : null;
      const errorCode = aiErr?.code ?? "INTERNAL_ERROR";
      const errorMessage = err instanceof Error ? err.message : "Đã xảy ra lỗi khi chấm bài.";
      const isUncertain = aiErr?.code === "TIMEOUT" && aiErr.dispatched;
      const finalStatus = isUncertain ? "uncertain" : "failed";

      await this.dbService.db
        .update(gradingJobs)
        .set({
          status: finalStatus,
          errorCode,
          errorMessage,
          updatedAt: new Date(),
          completedAt: new Date(),
        })
        .where(eq(gradingJobs.id, claimed.id));

      await this.dbService.db
        .update(submissions)
        .set({ status: finalStatus })
        .where(eq(submissions.id, claimed.submissionId));

      const partialTokens = aiErr?.partialUsage
        ? aiErr.partialUsage.promptTokenCount +
          aiErr.partialUsage.candidatesTokenCount +
          aiErr.partialUsage.thoughtsTokenCount
        : 0;

      // Refund quota only if request never reached provider or failed pre-dispatch
      if (claimed.quotaReserved && aiErr && !aiErr.dispatched) {
        await this.quotaService.releaseQuota(claimed.userId, effectiveQuotaDate);
      } else if (claimed.quotaReserved && aiErr?.dispatched) {
        // Provider processed, received stream tokens, or timed out after dispatch -> commit exact partial tokens
        await this.quotaService.commitQuota(claimed.userId, effectiveQuotaDate, partialTokens);
      }

      this.logger.warn(`Job ${claimed.id} ended with ${finalStatus} (${errorCode})`);
    }
  }

  private async persistSuccess(params: {
    job: typeof gradingJobs.$inferSelect;
    sub: typeof submissions.$inferSelect;
    quotaDate: string;
    overall: number;
    tr: number;
    cc: number;
    lr: number;
    gra: number;
    aiFeedback: unknown;
    modelUsed: string;
    inputTokens: number;
    outputTokens: number;
    reasoningTokens: number;
    latencyMs: number;
  }) {
    const now = new Date();
    const { job, sub } = params;

    let dbGradedAt = now;
    let updatedSub: typeof submissions.$inferSelect | undefined;

    if (this.dbService.hasRealPool) {
      const rows = await this.dbService.db.execute(sql`
        SELECT graded_at FROM public.finalize_grading_job(
          ${job.id}::uuid,
          ${sub.id}::uuid,
          ${job.userId}::uuid,
          ${params.quotaDate},
          ${params.overall.toFixed(1)}::numeric,
          ${params.tr.toFixed(1)}::numeric,
          ${params.cc.toFixed(1)}::numeric,
          ${params.lr.toFixed(1)}::numeric,
          ${params.gra.toFixed(1)}::numeric,
          ${JSON.stringify(params.aiFeedback)}::jsonb,
          ${params.modelUsed},
          ${params.inputTokens}::integer,
          ${params.outputTokens}::integer,
          ${params.reasoningTokens}::integer,
          ${params.latencyMs}::integer
        )
      `);
      const firstRow = rows[0] as { graded_at?: Date | string | null } | undefined;
      if (firstRow?.graded_at) {
        dbGradedAt = new Date(firstRow.graded_at);
      }
    } else {
      const [resRow] = await this.dbService.db
        .update(submissions)
        .set({
          status: "completed",
          overallBand: params.overall.toFixed(1),
          taskScore: params.tr.toFixed(1),
          coherenceScore: params.cc.toFixed(1),
          lexicalScore: params.lr.toFixed(1),
          grammarScore: params.gra.toFixed(1),
          aiFeedback: params.aiFeedback,
          modelUsed: params.modelUsed,
          inputTokens: params.inputTokens,
          outputTokens: params.outputTokens,
          reasoningTokens: params.reasoningTokens,
          latencyMs: params.latencyMs,
          gradedAt: now,
        })
        .where(eq(submissions.id, sub.id))
        .returning();

      updatedSub = resRow;

      await this.dbService.db
        .update(gradingJobs)
        .set({
          status: "completed",
          updatedAt: now,
          completedAt: now,
        })
        .where(eq(gradingJobs.id, job.id));

      if (job.quotaReserved) {
        await this.quotaService.commitQuota(
          job.userId,
          params.quotaDate,
          params.inputTokens + params.outputTokens + params.reasoningTokens,
        );
      }
    }

    const finalSub: typeof submissions.$inferSelect = updatedSub ?? {
      ...sub,
      status: "completed",
      overallBand: params.overall.toFixed(1),
      taskScore: params.tr.toFixed(1),
      coherenceScore: params.cc.toFixed(1),
      lexicalScore: params.lr.toFixed(1),
      grammarScore: params.gra.toFixed(1),
      aiFeedback: params.aiFeedback,
      modelUsed: params.modelUsed,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      reasoningTokens: params.reasoningTokens,
      latencyMs: params.latencyMs,
      gradedAt: dbGradedAt,
    };

    // Update L1 Cache with full persisted submission so future hits bypass DB completely
    await this.cacheService.setGradingCache({
      cacheKey: job.cacheKey,
      userId: job.userId,
      promptId: sub.promptId,
      contentSha256: sub.contentSha256,
      gradingMode: job.mode,
      model: params.modelUsed,
      rubricVersion: sub.rubricVersion,
      promptTemplateVersion: sub.promptTemplateVersion,
      overallBand: params.overall.toFixed(1),
      taskScore: params.tr.toFixed(1),
      coherenceScore: params.cc.toFixed(1),
      lexicalScore: params.lr.toFixed(1),
      grammarScore: params.gra.toFixed(1),
      aiFeedback: params.aiFeedback,
      existingSubmission: finalSub,
    });

    return finalSub;
  }

  /**
   * Branch 8: Explain Error
   * Checks explanation_cache -> dataset error_patterns -> existingNote before ever calling AI on ONLY the sentence context.
   */
  async explainError(userId: string, dto: ExplainErrorDto) {
    const cacheKey = sha256Hex(
      `${dto.code}|${dto.original.toLowerCase().trim()}|${dto.correction.toLowerCase().trim()}|${dto.sentenceContext.trim()}`,
    );

    const cached = await this.cacheService.getExplanationCache(cacheKey);
    if (cached) {
      return {
        source: cached.source,
        cacheHit: true,
        explanationVi: cached.explanationVi,
      };
    }

    // Search dataset error_patterns for a matching explanation
    const patternHits = await this.dbService.db
      .select()
      .from(errorPatterns)
      .where(ilike(errorPatterns.incorrect, `%${dto.original.trim()}%`))
      .limit(3);

    const bestPattern = patternHits.find((p) => p.explanationVi || p.explanationEn);
    if (bestPattern) {
      const text =
        bestPattern.explanationVi ||
        `${bestPattern.explanationEn ?? ""} (Gợi ý sửa: "${bestPattern.correct}")`;
      await this.cacheService.setExplanationCache({
        cacheKey,
        errorCode: dto.code,
        originalSpan: dto.original,
        correction: dto.correction,
        explanationVi: text,
        source: "dataset",
      });
      return {
        source: "dataset",
        cacheHit: false,
        explanationVi: text,
        example: { incorrect: bestPattern.incorrect, correct: bestPattern.correct },
      };
    }

    // Only call AI for contextual explanation using sentence context only (never full essay)
    const cfg = loadConfig();
    const settings = await this.quotaService.getRuntimeSettings();
    if (!settings.aiEnabled) {
      return {
        source: "fallback",
        cacheHit: false,
        explanationVi: dto.existingNote || `Nên chỉnh "${dto.original}" thành "${dto.correction}".`,
      };
    }

    const built = buildExplainErrorPrompt({
      code: dto.code,
      original: dto.original,
      correction: dto.correction,
      sentenceContext: dto.sentenceContext,
    });

    const res = await this.aiProvider.completeJson({
      operation: "explain_error",
      system: built.system,
      user: built.user,
      schema: aiExplainSchema,
      maxTokens: cfg.aiExplainMaxTokens,
      userId,
    });

    const combined = res.data.rule_tip
      ? `${res.data.explanation} Mẹo: ${res.data.rule_tip}`
      : res.data.explanation;

    await this.cacheService.setExplanationCache({
      cacheKey,
      errorCode: dto.code,
      originalSpan: dto.original,
      correction: dto.correction,
      explanationVi: combined,
      source: "ai",
    });

    return {
      source: "ai",
      cacheHit: false,
      explanationVi: combined,
    };
  }

  /**
   * Branch 9: Verify post-edit revision without re-running AI when content unchanged or deterministic check suffices.
   */
  async verifyRevision(userId: string, dto: VerifyRevisionDto) {
    const [parent] = await this.dbService.db
      .select()
      .from(submissions)
      .where(eq(submissions.id, dto.parentSubmissionId))
      .limit(1);

    if (!parent) throw new NotFoundException("Không tìm thấy bài nộp gốc.");
    if (parent.userId !== userId) throw new ForbiddenException("Không có quyền truy cập.");

    const oldSha = parent.contentSha256;
    const newSha = sha256Hex(normalizeContentForHash(dto.newContent));

    if (oldSha === newSha) {
      return {
        unchanged: true,
        fixed: false,
        message: "Nội dung bài viết chưa thay đổi so với lần chấm trước (0 token sử dụng).",
        requiresFullRegrade: false,
      };
    }

    // Specific error fix check (deterministic first, 0 AI calls)
    if (dto.errorOriginal && dto.suggestedCorrection) {
      const targetText = dto.editedSentence ?? dto.newContent;
      const stillHasOriginal = targetText
        .toLowerCase()
        .includes(dto.errorOriginal.trim().toLowerCase());
      const hasCorrection = targetText
        .toLowerCase()
        .includes(dto.suggestedCorrection.trim().toLowerCase());

      return {
        unchanged: false,
        fixed: !stillHasOriginal && hasCorrection,
        partiallyEdited: !stillHasOriginal && !hasCorrection,
        message:
          !stillHasOriginal && hasCorrection
            ? `Đã xác nhận sửa "${dto.errorOriginal}" thành "${dto.suggestedCorrection}". Bấm "Chấm lại toàn bài" để cập nhật điểm band chính thức.`
            : !stillHasOriginal
              ? `Cụm "${dto.errorOriginal}" đã được chỉnh sửa. Bấm "Chấm lại toàn bài" để cập nhật điểm mới.`
              : `Cụm "${dto.errorOriginal}" vẫn còn trong đoạn văn.`,
        requiresFullRegrade: true,
      };
    }

    return {
      unchanged: false,
      message:
        "Bài viết đã được chỉnh sửa. Bạn có thể bấm 'Chấm lại toàn bài' để tính điểm mới nhất.",
      requiresFullRegrade: true,
    };
  }

  /**
   * Branch 10: Model/Sample Essay lookup (dataset first, memory LRU, DB cache, AI only if missing and explicitly requested).
   */
  async getOrGenerateSampleEssay(userId: string, dto: SampleEssayDto) {
    const targetBand = dto.targetBand ?? 7.5;
    const memKey = `${dto.promptId}|${targetBand.toFixed(1)}`;
    const memHit = this.sampleEssayCache.get(memKey);
    if (memHit && memHit.expiresAt > Date.now()) {
      return { ...memHit.value, cacheHit: true };
    }

    // 1. Check local dataset sample essays first (0 AI calls, 0 DB calls)
    if (this.topicsService) {
      const localSamples = await this.topicsService.getDatasetSamples(dto.promptId);
      if (localSamples.items.length > 0) {
        const s = localSamples.items[0]!;
        const payload = {
          source: "dataset",
          sample: {
            id: s.id,
            essay: s.essay,
            wordCount: s.wordCount,
            criterionMean: s.scores.mean,
            scoreOrigin: s.scoreOrigin,
            humanVerified: s.humanVerified,
            license: s.license,
          },
        };
        if (this.sampleEssayCache.size >= 50) {
          const oldestKey = this.sampleEssayCache.keys().next().value;
          if (oldestKey) this.sampleEssayCache.delete(oldestKey);
        }
        this.sampleEssayCache.set(memKey, { expiresAt: Date.now() + 1_800_000, value: payload });
        return { ...payload, cacheHit: true };
      }
    }

    // 2. Ensure local/custom prompt exists in PostgreSQL before querying/inserting sample_essays (prevents 404 & FK 23503)
    const prompt = await this.resolvePromptRow(dto.promptId, dto.customPrompt);

    // 3. Check DB cached sample_essays (0 AI calls)
    const existing = await this.dbService.db
      .select()
      .from(sampleEssays)
      .where(and(eq(sampleEssays.promptId, prompt.id), eq(sampleEssays.referenceCandidate, true)))
      .orderBy(desc(sampleEssays.criterionMean))
      .limit(1);

    if (existing.length > 0) {
      const s = existing[0]!;
      const payload = {
        source: s.sourceId === "ai_generated" ? "cache" : "dataset",
        sample: {
          id: s.id,
          essay: s.essay,
          wordCount: s.wordCount,
          criterionMean: s.criterionMean ? Number(s.criterionMean) : null,
          scoreOrigin: s.scoreOrigin,
          humanVerified: s.humanVerified,
          license: s.license,
        },
      };
      if (this.sampleEssayCache.size >= 50) {
        const oldestKey = this.sampleEssayCache.keys().next().value;
        if (oldestKey) this.sampleEssayCache.delete(oldestKey);
      }
      this.sampleEssayCache.set(memKey, { expiresAt: Date.now() + 1_800_000, value: payload });
      return { ...payload, cacheHit: true };
    }

    // 4. Otherwise reserve quota & generate once, then persist for reuse
    const quotaDate = await this.quotaService.reserveQuota(userId, "fast");
    const cfg = loadConfig();

    try {
      const built = buildSampleEssayPrompt({
        promptContext: summarizePromptContext(prompt),
        targetBand,
      });

      const res = await this.aiProvider.completeJson({
        operation: "sample_essay",
        system: built.system,
        user: built.user,
        schema: aiSampleSchema,
        maxTokens: cfg.aiSampleMaxTokens,
        userId,
      });

      const sampleId = `sample_ai_${sha256Hex(`${prompt.id}|${targetBand}`).slice(0, 20)}`;
      const words = res.data.essay.trim().split(/\s+/).length;

      const [saved] = await this.dbService.db
        .insert(sampleEssays)
        .values({
          id: sampleId,
          promptId: prompt.id,
          essay: res.data.essay,
          wordCount: words,
          criterionMean: targetBand.toFixed(2),
          referenceCandidate: true,
          scoreOrigin: "ai_generated",
          humanVerified: false,
          sourceId: "ai_generated",
          license: "generated",
        })
        .onConflictDoNothing()
        .returning();

      await this.quotaService.commitQuota(userId, quotaDate, res.inputTokens + res.outputTokens);

      const payload = {
        source: "ai",
        sample: {
          id: saved?.id ?? sampleId,
          essay: res.data.essay,
          wordCount: words,
          criterionMean: targetBand,
          scoreOrigin: "ai_generated",
          humanVerified: false,
          license: "generated",
        },
      };
      if (this.sampleEssayCache.size >= 50) {
        const oldestKey = this.sampleEssayCache.keys().next().value;
        if (oldestKey) this.sampleEssayCache.delete(oldestKey);
      }
      this.sampleEssayCache.set(memKey, { expiresAt: Date.now() + 1_800_000, value: payload });
      return { ...payload, cacheHit: false };
    } catch (err) {
      await this.quotaService.releaseQuota(userId, quotaDate);
      throw err;
    }
  }
}

@Controller("grading")
@UseGuards(JwtAuthGuard)
export class GradingController {
  constructor(private readonly gradingService: GradingService) {}

  @Post("submit")
  @HttpCode(202)
  submit(@Req() req: AuthenticatedRequest, @Body() body: SubmitGradingDto) {
    return this.gradingService.submitForGrading(req.user!.id, body);
  }

  @Post("submit-stream")
  @HttpCode(200)
  async submitStream(
    @Req() req: AuthenticatedRequest,
    @Body() body: SubmitGradingDto,
    @Res() res: Response,
  ) {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.socket?.setTimeout?.(0);
    res.flushHeaders();

    let closed = false;
    const heartbeat = setInterval(() => {
      if (closed || res.writableEnded) return;
      res.write(": keepalive\n\n");
      if (typeof (res as unknown as { flush?: () => void }).flush === "function") {
        (res as unknown as { flush: () => void }).flush();
      }
    }, 15_000);
    heartbeat.unref?.();

    req.on("close", () => {
      closed = true;
      clearInterval(heartbeat);
    });

    const emit = (event: string, data: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      if (typeof (res as unknown as { flush?: () => void }).flush === "function") {
        (res as unknown as { flush: () => void }).flush();
      }
    };

    try {
      await this.gradingService.streamSubmissionGrading(req.user!.id, body, emit);
    } catch (err) {
      const status =
        typeof (err as { getStatus?: () => number })?.getStatus === "function"
          ? (err as { getStatus: () => number }).getStatus()
          : 500;
      const resp =
        typeof (err as { getResponse?: () => unknown })?.getResponse === "function"
          ? (err as { getResponse: () => unknown }).getResponse()
          : null;
      const code =
        resp && typeof resp === "object" && "code" in resp
          ? String((resp as { code: unknown }).code)
          : err instanceof AiProviderError
            ? err.code
            : "GRADING_FAILED";
      const message =
        resp && typeof resp === "object" && "message" in resp
          ? String((resp as { message: unknown }).message)
          : err instanceof Error
            ? err.message
            : "Không thể hoàn tất chấm bài.";
      emit("error", { status, code, message });
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        res.end();
      }
    }
  }

  @Post("explain-error")
  explainError(@Req() req: AuthenticatedRequest, @Body() body: ExplainErrorDto) {
    return this.gradingService.explainError(req.user!.id, body);
  }

  @Post("verify-revision")
  verifyRevision(@Req() req: AuthenticatedRequest, @Body() body: VerifyRevisionDto) {
    return this.gradingService.verifyRevision(req.user!.id, body);
  }

  @Post("sample-essay")
  sampleEssay(@Req() req: AuthenticatedRequest, @Body() body: SampleEssayDto) {
    return this.gradingService.getOrGenerateSampleEssay(req.user!.id, body);
  }
}

@Module({
  imports: [JobsModule, WritingModule, TopicsModule],
  controllers: [GradingController],
  providers: [GradingService],
  exports: [GradingService],
})
export class GradingModule {}
