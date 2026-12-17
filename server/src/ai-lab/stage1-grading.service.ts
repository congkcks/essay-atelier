import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { AiTelemetryService } from "../ai-provider/ai-telemetry.service";
import {
  STAGE1_GEMINI_RESPONSE_SCHEMA,
  STAGE1_GRADE_SCHEMA,
  buildStage1GradePrompt,
} from "../ai-provider/prompt-builder";
import { ShopAiKeyGeminiService } from "../ai-provider/shopaikey-gemini.service";
import { ShopAiKeyError } from "../ai-provider/shopaikey-gemini.types";
import { GRADING_RESULT_CACHE, normalizeContentForHash, sha256Hex } from "../cache/cache.module";
import type {
  CachedStage1Grade,
  GradingCacheStats,
  IGradingResultCache,
} from "../cache/grading-cache.interface";
import { clampBand, overallBand } from "../common/scoring.util";
import { loadConfig } from "../config/env";
import type { NormalizedWritingPrompt } from "../dataset/local-dataset.service";
import { TOPIC_REPOSITORY, type ITopicRepository } from "../dataset/topic.repository";
import { verifyAndLocateErrors, type VerifiedErrorItem } from "../grading/highlight.util";
import {
  runLocalAnalysis,
  validateSubmissionInput,
  type LocalAnalysisResult,
} from "../writing/local-analyzer";

export type Stage1GradingMode = "local" | "quick" | "fast" | "deep";

export interface Stage1TokenUsage {
  promptTokenCount: number;
  candidatesTokenCount: number;
  totalTokenCount: number;
  thoughtsTokenCount: number;
  cachedContentTokenCount: number;
}

export interface Stage1TimingBreakdown {
  promptPrepMs: number;
  providerCallMs: number;
  responseParseMs: number;
  totalLatencyMs: number;
}

export interface Stage1GradeResponse {
  topic: Pick<
    NormalizedWritingPrompt,
    "id" | "title" | "prompt" | "levelLabel" | "category" | "writingType" | "minWords" | "maxWords" | "source"
  >;
  gradingMode: "local" | "quick" | "deep";
  isPracticeEstimate: true;
  disclaimer: string;
  cacheHit: boolean;
  deduplicated: boolean;
  model: string;
  latencyMs: number;
  timings: Stage1TimingBreakdown;
  finishReason: string;
  compatibilityFallbackUsed: boolean;
  languageUncertain?: boolean;
  /** Tokens consumed by THIS request (always 0 on cache hit, deduplicated, or local mode). */
  usage: Stage1TokenUsage;
  /** Tokens originally consumed when this cached result was created (only set on cacheHit=true). */
  historicalUsage?: Stage1TokenUsage;
  overallBand: number | null;
  scores: {
    tr: number;
    cc: number;
    lr: number;
    gra: number;
  } | null;
  comments: {
    tr: string;
    cc: string;
    lr: string;
    gra: string;
  } | null;
  summary: string;
  errors: VerifiedErrorItem[];
  tips: string[];
  localAnalysis: LocalAnalysisResult;
  cacheStats: GradingCacheStats;
}

const ZERO_USAGE: Stage1TokenUsage = {
  promptTokenCount: 0,
  candidatesTokenCount: 0,
  totalTokenCount: 0,
  thoughtsTokenCount: 0,
  cachedContentTokenCount: 0,
};

export function computeStage1CacheKey(params: {
  topicId: string;
  promptText: string;
  normalizedEssay: string;
  rubricVersion: string;
  promptTemplateVersion: string;
  modelId: string;
  gradingMode?: string;
}): string {
  return sha256Hex(
    [
      params.topicId,
      params.promptText.trim(),
      params.normalizedEssay,
      params.rubricVersion,
      params.promptTemplateVersion,
      params.modelId,
      params.gradingMode ?? "quick",
    ].join("|"),
  );
}

@Injectable()
export class Stage1GradingService {
  private readonly logger = new Logger(Stage1GradingService.name);
  private readonly inFlightByCacheKey = new Map<string, Promise<Stage1GradeResponse>>();
  private readonly inFlightByIdempotency = new Map<string, Promise<Stage1GradeResponse>>();

  constructor(
    @Inject(TOPIC_REPOSITORY) private readonly topicRepository: ITopicRepository,
    private readonly geminiService: ShopAiKeyGeminiService,
    private readonly telemetryService: AiTelemetryService,
    @Inject(GRADING_RESULT_CACHE) private readonly cache: IGradingResultCache,
  ) {}

  getCacheStats(): GradingCacheStats {
    return this.cache.stats();
  }

  private mapShopAiKeyError(err: ShopAiKeyError): HttpException {
    const payload = {
      code: err.code,
      message: err.message,
      model: err.options?.model,
      finishReason: err.options?.finishReason,
      retryAfterSeconds: err.retryAfterSeconds,
    };

    switch (err.code) {
      case "MISSING_API_KEY":
      case "NO_ELIGIBLE_MODEL":
      case "MODEL_UNSUPPORTED":
      case "BAD_REQUEST":
        return new BadRequestException(payload);
      case "AUTH_ERROR":
        return new HttpException(payload, err.httpStatus ?? HttpStatus.UNAUTHORIZED);
      case "PAYMENT_REQUIRED":
        return new HttpException(payload, HttpStatus.PAYMENT_REQUIRED);
      case "MODEL_NOT_FOUND":
        return new HttpException(payload, HttpStatus.NOT_FOUND);
      case "RATE_LIMIT":
        return new HttpException(payload, HttpStatus.TOO_MANY_REQUESTS);
      case "TIMEOUT":
        return new HttpException(payload, HttpStatus.GATEWAY_TIMEOUT);
      case "CIRCUIT_OPEN":
      case "PROVIDER_ERROR":
      case "NETWORK_ERROR":
        return new ServiceUnavailableException(payload);
      case "SAFETY_BLOCKED":
      case "MAX_TOKENS_TRUNCATED":
      case "EMPTY_RESPONSE":
      case "INVALID_JSON":
      case "INVALID_SCHEMA":
        return new BadGatewayException(payload);
      default:
        return new ServiceUnavailableException(payload);
    }
  }

  async gradeEssay(input: {
    topicId: string;
    essay: string;
    gradingMode?: Stage1GradingMode;
    idempotencyKey?: string;
    model?: string;
  }): Promise<Stage1GradeResponse> {
    const requestStart = Date.now();
    const cfg = loadConfig();
    const rawMode = input.gradingMode ?? "quick";
    const mode: "local" | "quick" | "deep" =
      rawMode === "local" ? "local" : rawMode === "deep" ? "deep" : "quick";

    // 1. Validate topicId and load single topic from TopicRepository (never whole dataset)
    const topic = await this.topicRepository.getTopicById(input.topicId.trim());

    // 2. Deterministic input validation (0 AI calls)
    const maxWords = topic.maxWords
      ? Math.min(cfg.essayMaxWords, topic.maxWords)
      : cfg.essayMaxWords;
    const validation = validateSubmissionInput(input.essay, cfg.essayMinWords, maxWords);
    if (!validation.valid) {
      throw new BadRequestException({
        code: validation.errorCode,
        message: validation.message,
        wordCount: validation.wordCount,
      });
    }

    const normalizedEssay = normalizeContentForHash(input.essay);
    const localAnalysis = runLocalAnalysis(normalizedEssay);

    const topicSummary: Stage1GradeResponse["topic"] = {
      id: topic.id,
      title: topic.title,
      prompt: topic.prompt,
      levelLabel: topic.levelLabel,
      category: topic.category,
      writingType: topic.writingType,
      minWords: topic.minWords,
      maxWords: topic.maxWords,
      source: topic.source,
    };

    // Local-only mode: free deterministic stats (0 AI calls)
    if (mode === "local") {
      const totalLatencyMs = Date.now() - requestStart;
      return {
        topic: topicSummary,
        gradingMode: "local",
        isPracticeEstimate: true,
        disclaimer: "Kiểm tra cục bộ (0 token AI) — không phải điểm thi IELTS chính thức.",
        cacheHit: false,
        deduplicated: false,
        model: "local-rules",
        latencyMs: totalLatencyMs,
        timings: {
          promptPrepMs: 0,
          providerCallMs: 0,
          responseParseMs: 0,
          totalLatencyMs,
        },
        finishReason: "LOCAL_ONLY",
        compatibilityFallbackUsed: false,
        ...(validation.languageUncertain ? { languageUncertain: true } : {}),
        usage: ZERO_USAGE,
        overallBand: null,
        scores: null,
        comments: null,
        summary: `Phát hiện ${localAnalysis.issues.length} lỗi cục bộ, ${localAnalysis.wordCount} từ, ${localAnalysis.sentenceCount} câu.`,
        errors: [],
        tips: [],
        localAnalysis,
        cacheStats: this.cache.stats(),
      };
    }

    // 3. Check idempotency key deduplication if caller provided one
    const idemKey = input.idempotencyKey?.trim();
    if (idemKey) {
      const existingByIdem = this.inFlightByIdempotency.get(idemKey);
      if (existingByIdem) {
        const res = await existingByIdem;
        this.telemetryService.recordDeduplicated({
          operation: `stage1_${mode}`,
          model: res.model,
          totalLatencyMs: Date.now() - requestStart,
        });
        return {
          ...res,
          deduplicated: true,
          usage: ZERO_USAGE,
          cacheStats: this.cache.stats(),
        };
      }
    }

    // 4. Resolve model via ModelRouter (from cached model list; never fetches /models per call)
    let resolvedModelId: string;
    try {
      const resolved = await this.geminiService.resolveModel(input.model, mode);
      resolvedModelId = resolved.model.id;
    } catch (err) {
      if (err instanceof ShopAiKeyError) throw this.mapShopAiKeyError(err);
      throw err;
    }

    // 5. Deterministic hash of topic + essay + rubric + model + prompt template version + mode
    const cacheKey = computeStage1CacheKey({
      topicId: topic.id,
      promptText: topic.prompt,
      normalizedEssay,
      rubricVersion: cfg.rubricVersion,
      promptTemplateVersion: cfg.promptTemplateVersion,
      modelId: resolvedModelId,
      gradingMode: mode,
    });

    // 6. Exact cache check (0 AI calls, 0 new tokens consumed)
    const cached = await this.cache.get(cacheKey);
    if (cached) {
      const totalLatencyMs = Date.now() - requestStart;
      this.telemetryService.recordCacheHit({
        operation: `stage1_${mode}`,
        model: cached.model,
        totalLatencyMs,
      });
      this.logger.log(`Stage1 grade cache HIT topic=${topic.id} model=${cached.model}`);
      return {
        topic: topicSummary,
        gradingMode: mode,
        isPracticeEstimate: true,
        disclaimer: "Điểm số mang tính ước lượng luyện tập, không phải điểm thi IELTS chính thức.",
        cacheHit: true,
        deduplicated: false,
        model: cached.model,
        latencyMs: totalLatencyMs,
        timings: {
          promptPrepMs: 0,
          providerCallMs: 0,
          responseParseMs: 0,
          totalLatencyMs,
        },
        finishReason: cached.finishReason,
        compatibilityFallbackUsed: false,
        ...(validation.languageUncertain ? { languageUncertain: true } : {}),
        usage: ZERO_USAGE,
        historicalUsage: cached.usage,
        overallBand: cached.overallBand,
        scores: cached.scores,
        comments: cached.comments,
        summary: cached.summary,
        errors: cached.errors,
        tips: cached.tips,
        localAnalysis: cached.localAnalysis,
        cacheStats: this.cache.stats(),
      };
    }

    // 7. In-flight deduplication by content hash (reuse identical active promise)
    const existingFlight = this.inFlightByCacheKey.get(cacheKey);
    if (existingFlight) {
      const res = await existingFlight;
      this.telemetryService.recordDeduplicated({
        operation: `stage1_${mode}`,
        model: res.model,
        totalLatencyMs: Date.now() - requestStart,
      });
      this.logger.log(`Stage1 grade deduplicated topic=${topic.id} model=${resolvedModelId}`);
      return {
        ...res,
        deduplicated: true,
        usage: ZERO_USAGE,
        cacheStats: this.cache.stats(),
      };
    }

    // 8. Execute single generateContent request
    const flightPromise = (async (): Promise<Stage1GradeResponse> => {
      const prepStart = Date.now();
      const promptBuilt = buildStage1GradePrompt({
        topicId: topic.id,
        title: topic.title,
        prompt: topic.prompt,
        writingType: topic.writingType,
        levelLabel: topic.levelLabel,
        minWords: topic.minWords,
        figure: topic.figure,
        bulletPoints: topic.bulletPoints,
        essay: normalizedEssay,
        wordCount: localAnalysis.wordCount,
      });
      const promptPrepMs = Date.now() - prepStart;

      let aiRes;
      try {
        aiRes = await this.geminiService.generateContentJson({
          systemInstruction: promptBuilt.systemInstruction,
          userPrompt: promptBuilt.userPrompt,
          schema: STAGE1_GRADE_SCHEMA,
          model: resolvedModelId,
          taskMode: mode,
          temperature: 0.1,
          maxOutputTokens:
            mode === "deep" ? cfg.aiDeepMaxTokens : cfg.gradingMaxOutputTokens,
          responseMimeType: "application/json",
          responseSchema: STAGE1_GEMINI_RESPONSE_SCHEMA,
          thinkingBudget: 0,
        });
      } catch (err) {
        if (err instanceof ShopAiKeyError) {
          this.telemetryService.recordAiError({
            operation: `stage1_${mode}`,
            model: resolvedModelId,
            errorCode: err.code,
            promptPrepMs,
            providerCallMs: 0,
            responseParseMs: 0,
            totalLatencyMs: Date.now() - requestStart,
          });
          this.logger.warn(
            `Stage1 grade failed topic=${topic.id} model=${resolvedModelId} code=${err.code}`,
          );
          throw this.mapShopAiKeyError(err);
        }
        throw err;
      }

      const tr = clampBand(aiRes.data.scores.tr);
      const cc = clampBand(aiRes.data.scores.cc);
      const lr = clampBand(aiRes.data.scores.lr);
      const gra = clampBand(aiRes.data.scores.gra);
      const overall = overallBand([tr, cc, lr, gra]);

      const verifiedErrors = verifyAndLocateErrors(normalizedEssay, aiRes.data.errors.slice(0, 5));
      const tips = aiRes.data.tips.slice(0, 2);
      const totalLatencyMs = Date.now() - requestStart;

      const usageSnapshot: Stage1TokenUsage = {
        promptTokenCount: aiRes.usage.promptTokenCount,
        candidatesTokenCount: aiRes.usage.candidatesTokenCount,
        totalTokenCount: aiRes.usage.totalTokenCount,
        thoughtsTokenCount: aiRes.usage.thoughtsTokenCount,
        cachedContentTokenCount: aiRes.usage.cachedContentTokenCount,
      };

      const cacheRecord: CachedStage1Grade = {
        cacheKey,
        topicId: topic.id,
        model: aiRes.model,
        rubricVersion: cfg.rubricVersion,
        promptTemplateVersion: cfg.promptTemplateVersion,
        overallBand: overall,
        scores: { tr, cc, lr, gra },
        comments: aiRes.data.comments,
        summary: aiRes.data.summary,
        errors: verifiedErrors,
        tips,
        localAnalysis,
        finishReason: aiRes.finishReason,
        usage: usageSnapshot,
        createdAt: new Date().toISOString(),
      };

      await this.cache.set(cacheKey, cacheRecord);

      this.telemetryService.recordAiSuccess({
        operation: `stage1_${mode}`,
        model: aiRes.model,
        promptPrepMs,
        providerCallMs: aiRes.providerCallMs,
        responseParseMs: aiRes.responseParseMs,
        totalLatencyMs,
        promptTokenCount: usageSnapshot.promptTokenCount,
        candidatesTokenCount: usageSnapshot.candidatesTokenCount,
        totalTokenCount: usageSnapshot.totalTokenCount,
        thoughtsTokenCount: usageSnapshot.thoughtsTokenCount,
      });

      this.logger.log(
        `Stage1 grade completed topic=${topic.id} model=${aiRes.model} prep=${promptPrepMs}ms call=${aiRes.providerCallMs}ms parse=${aiRes.responseParseMs}ms total=${totalLatencyMs}ms tokens=${usageSnapshot.totalTokenCount}`,
      );

      return {
        topic: topicSummary,
        gradingMode: mode,
        isPracticeEstimate: true,
        disclaimer: "Điểm số mang tính ước lượng luyện tập, không phải điểm thi IELTS chính thức.",
        cacheHit: false,
        deduplicated: false,
        model: aiRes.model,
        latencyMs: totalLatencyMs,
        timings: {
          promptPrepMs,
          providerCallMs: aiRes.providerCallMs,
          responseParseMs: aiRes.responseParseMs,
          totalLatencyMs,
        },
        finishReason: aiRes.finishReason,
        compatibilityFallbackUsed: aiRes.compatibilityFallbackUsed,
        ...(validation.languageUncertain ? { languageUncertain: true } : {}),
        usage: usageSnapshot,
        overallBand: overall,
        scores: { tr, cc, lr, gra },
        comments: aiRes.data.comments,
        summary: aiRes.data.summary,
        errors: verifiedErrors,
        tips,
        localAnalysis,
        cacheStats: this.cache.stats(),
      };
    })();

    this.inFlightByCacheKey.set(cacheKey, flightPromise);
    if (idemKey) this.inFlightByIdempotency.set(idemKey, flightPromise);

    try {
      return await flightPromise;
    } finally {
      this.inFlightByCacheKey.delete(cacheKey);
      if (idemKey) this.inFlightByIdempotency.delete(idemKey);
    }
  }
}
