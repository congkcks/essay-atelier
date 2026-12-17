import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { and, desc, eq, ilike } from "drizzle-orm";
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
}

@Injectable()
export class GradingService {
  private readonly logger = new Logger(GradingService.name);

  constructor(
    private readonly dbService: DatabaseService,
    private readonly aiProvider: AiProviderService,
    private readonly cacheService: CacheService,
    private readonly quotaService: QuotaService,
    private readonly jobsService: JobsService,
    private readonly writingService: WritingService,
  ) {}

  async submitForGrading(userId: string, dto: SubmitGradingDto) {
    const mode = dto.mode ?? "fast";
    const settings = await this.quotaService.getRuntimeSettings();
    const cfg = loadConfig();

    // Branch 1: Fast deterministic input validation (0 AI calls)
    const validation = validateSubmissionInput(dto.content, settings.minWords, settings.maxWords);
    if (!validation.valid) {
      throw new BadRequestException({
        code: validation.errorCode,
        message: validation.message,
        wordCount: validation.wordCount,
      });
    }

    const [prompt] = await this.dbService.db
      .select()
      .from(writingPrompts)
      .where(eq(writingPrompts.id, dto.promptId))
      .limit(1);

    if (!prompt) {
      throw new NotFoundException("Không tìm thấy đề bài.");
    }

    const [userRow] = await this.dbService.db
      .select({ cefrLevel: users.cefrLevel })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const cefrLevel = userRow?.cefrLevel ?? "B1";

    // Determine revision version number
    let versionNumber = 1;
    if (dto.parentSubmissionId) {
      const [parent] = await this.dbService.db
        .select({
          id: submissions.id,
          userId: submissions.userId,
          versionNumber: submissions.versionNumber,
        })
        .from(submissions)
        .where(eq(submissions.id, dto.parentSubmissionId))
        .limit(1);
      if (parent && parent.userId === userId) {
        versionNumber = parent.versionNumber + 1;
      }
    }

    const normalizedContent = normalizeContentForHash(dto.content);
    const contentSha256 = sha256Hex(normalizedContent);

    // Branch 5: Local analysis runs immediately (0 AI calls)
    const localAnalysis = await this.writingService.analyzeLocal(normalizedContent);

    // Local-only mode (free unlimited fallback)
    if (mode === "local") {
      const [sub] = await this.dbService.db
        .insert(submissions)
        .values({
          userId,
          promptId: prompt.id,
          parentSubmissionId: dto.parentSubmissionId ?? null,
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
      promptVersion: prompt.version,
      cefrLevel,
      mode,
      rubricVersion: cfg.rubricVersion,
      promptTemplateVersion: cfg.promptTemplateVersion,
      model: modelToUse,
      contentSha256,
    });

    // Branch 2: Check user-scoped cache (0 AI calls on hit)
    const cached = await this.cacheService.getGradingCache(cacheKey, userId);
    if (cached) {
      const [sub] = await this.dbService.db
        .insert(submissions)
        .values({
          userId,
          promptId: prompt.id,
          parentSubmissionId: dto.parentSubmissionId ?? null,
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
        .returning();

      await this.aiProvider.logUsage({
        userId,
        operation: mode === "deep" ? "deep_grade" : "fast_grade",
        model: cached.model,
        cacheHit: true,
        status: "cache_hit",
      });

      return {
        mode,
        cacheHit: true,
        deduplicated: false,
        submission: sub,
        localAnalysis,
      };
    }

    // Branch 3: Deduplication for identical active job
    const idempotencyKey = sha256Hex(`${userId}|${prompt.id}|${mode}|${contentSha256}`);
    const [existingJob] = await this.dbService.db
      .select()
      .from(gradingJobs)
      .where(and(eq(gradingJobs.userId, userId), eq(gradingJobs.idempotencyKey, idempotencyKey)))
      .orderBy(desc(gradingJobs.createdAt))
      .limit(1);

    if (existingJob && (existingJob.status === "pending" || existingJob.status === "processing")) {
      const [existingSub] = await this.dbService.db
        .select()
        .from(submissions)
        .where(eq(submissions.id, existingJob.submissionId))
        .limit(1);

      return {
        mode,
        cacheHit: false,
        deduplicated: true,
        jobId: existingJob.id,
        submissionId: existingJob.submissionId,
        status: existingJob.status,
        submission: existingSub ?? null,
        localAnalysis,
      };
    }

    // Branch 4: Transactional quota + budget check
    const quotaDate = await this.quotaService.reserveQuota(userId, mode);

    let createdSubId = "";
    let createdJobId = "";
    try {
      const created = await this.dbService.db.transaction(async (tx) => {
        const [sub] = await tx
          .insert(submissions)
          .values({
            userId,
            promptId: prompt.id,
            parentSubmissionId: dto.parentSubmissionId ?? null,
            versionNumber,
            content: normalizedContent,
            contentSha256,
            wordCount: validation.wordCount,
            durationSeconds: Math.round(dto.durationSeconds ?? 0),
            gradingMode: mode,
            status: "pending",
            localAnalysis,
            modelUsed: modelToUse,
            rubricVersion: cfg.rubricVersion,
            promptTemplateVersion: cfg.promptTemplateVersion,
          })
          .returning();

        const [job] = await tx
          .insert(gradingJobs)
          .values({
            userId,
            submissionId: sub!.id,
            idempotencyKey,
            cacheKey,
            mode,
            status: "pending",
            quotaReserved: true,
          })
          .returning();

        return { sub: sub!, job: job! };
      });

      createdSubId = created.sub.id;
      createdJobId = created.job.id;
    } catch (err) {
      await this.quotaService.releaseQuota(userId, quotaDate);
      // Handle race condition on partial unique index gracefully
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === "23505") {
        const [raceJob] = await this.dbService.db
          .select()
          .from(gradingJobs)
          .where(
            and(eq(gradingJobs.userId, userId), eq(gradingJobs.idempotencyKey, idempotencyKey)),
          )
          .orderBy(desc(gradingJobs.createdAt))
          .limit(1);
        if (raceJob) {
          return {
            mode,
            cacheHit: false,
            deduplicated: true,
            jobId: raceJob.id,
            submissionId: raceJob.submissionId,
            status: raceJob.status,
            localAnalysis,
          };
        }
      }
      throw err;
    }

    // Dispatch async background execution (non-blocking, bounded by AI concurrency semaphore)
    setImmediate(() => {
      void this.processGradingJob(createdJobId, quotaDate);
    });

    return {
      mode,
      cacheHit: false,
      deduplicated: false,
      jobId: createdJobId,
      submissionId: createdSubId,
      status: "pending",
      localAnalysis,
    };
  }

  async processGradingJob(jobId: string, quotaDate?: string) {
    const claimed = await this.jobsService.claimJobById(jobId, 45);
    if (!claimed) return;

    const effectiveQuotaDate = quotaDate ?? claimed.createdAt.toISOString().slice(0, 10);
    const settings = await this.quotaService.getRuntimeSettings();
    const cfg = loadConfig();

    try {
      const [sub] = await this.dbService.db
        .select()
        .from(submissions)
        .where(eq(submissions.id, claimed.submissionId))
        .limit(1);

      if (!sub) {
        throw new Error("Submission missing");
      }

      const [prompt] = await this.dbService.db
        .select()
        .from(writingPrompts)
        .where(eq(writingPrompts.id, sub.promptId))
        .limit(1);

      const [userRow] = await this.dbService.db
        .select({ cefrLevel: users.cefrLevel })
        .from(users)
        .where(eq(users.id, claimed.userId))
        .limit(1);

      const promptContext = prompt ? summarizePromptContext(prompt) : `Prompt ID: ${sub.promptId}`;

      // Mark aiDispatchedAt before calling external proxy (so restart recovery knows dispatch occurred)
      await this.dbService.db
        .update(gradingJobs)
        .set({ aiDispatchedAt: new Date(), updatedAt: new Date() })
        .where(eq(gradingJobs.id, claimed.id));

      await this.dbService.db
        .update(submissions)
        .set({ status: "processing" })
        .where(eq(submissions.id, sub.id));

      if (claimed.mode === "deep") {
        // Branch 7: On-demand deep grading
        const built = buildDeepGradePrompt({
          promptContext,
          cefrLevel: userRow?.cefrLevel ?? "B1",
          essay: sub.content,
        });

        const res = await this.aiProvider.completeJson({
          operation: "deep_grade",
          system: built.system,
          user: built.user,
          schema: aiDeepGradeSchema,
          model: cfg.aiDeepModel,
          maxTokens: settings.deepMaxTokens,
          maxConcurrency: settings.aiConcurrency,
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
        // Branch 6: Fast AI grading (default)
        const built = buildFastGradePrompt({
          promptContext,
          cefrLevel: userRow?.cefrLevel ?? "B1",
          essay: sub.content,
        });

        const res = await this.aiProvider.completeJson({
          operation: "fast_grade",
          system: built.system,
          user: built.user,
          schema: aiFastGradeSchema,
          model: cfg.aiModel,
          maxTokens: settings.fastMaxTokens,
          maxConcurrency: settings.aiConcurrency,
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

      // Refund quota only if request never reached provider or failed pre-dispatch
      if (claimed.quotaReserved && aiErr && !aiErr.dispatched) {
        await this.quotaService.releaseQuota(claimed.userId, effectiveQuotaDate);
      } else if (claimed.quotaReserved && aiErr?.dispatched) {
        // Provider processed or timed out after dispatch -> count as used (0 tokens logged)
        await this.quotaService.commitQuota(claimed.userId, effectiveQuotaDate, 0);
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
    });

    await this.dbService.db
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
      .where(eq(submissions.id, sub.id));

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
   * Branch 10: Model/Sample Essay lookup (dataset first, AI only if missing and explicitly requested).
   */
  async getOrGenerateSampleEssay(userId: string, dto: SampleEssayDto) {
    const [prompt] = await this.dbService.db
      .select()
      .from(writingPrompts)
      .where(eq(writingPrompts.id, dto.promptId))
      .limit(1);

    if (!prompt) throw new NotFoundException("Không tìm thấy đề bài.");

    // 1. Check dataset / cached sample_essays first (0 AI calls)
    const existing = await this.dbService.db
      .select()
      .from(sampleEssays)
      .where(and(eq(sampleEssays.promptId, prompt.id), eq(sampleEssays.referenceCandidate, true)))
      .orderBy(desc(sampleEssays.criterionMean))
      .limit(1);

    if (existing.length > 0) {
      const s = existing[0]!;
      return {
        source: s.sourceId === "ai_generated" ? "cache" : "dataset",
        cacheHit: true,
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
    }

    // 2. Otherwise reserve quota & generate once, then persist for reuse
    const quotaDate = await this.quotaService.reserveQuota(userId, "fast");
    const cfg = loadConfig();
    const targetBand = dto.targetBand ?? 7.5;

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

      return {
        source: "ai",
        cacheHit: false,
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
  imports: [JobsModule, WritingModule],
  controllers: [GradingController],
  providers: [GradingService],
  exports: [GradingService],
})
export class GradingModule {}
