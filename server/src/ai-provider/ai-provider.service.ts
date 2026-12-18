import { Injectable, Logger } from "@nestjs/common";
import { z } from "zod";
import { loadConfig } from "../config/env";
import { DatabaseService } from "../db/database.service";
import { aiUsageLogs } from "../db/schema";
import { isPlaceholderApiKey } from "./model-selector";
import { ShopAiKeyGeminiService } from "./shopaikey-gemini.service";
import { ShopAiKeyError, type NormalizedUsageMetadata, type StreamFailurePhase } from "./shopaikey-gemini.types";

export class AiProviderError extends Error {
  constructor(
    public readonly code:
      | "MISSING_CONFIG"
      | "BAD_REQUEST"
      | "AUTH_ERROR"
      | "MODEL_NOT_FOUND"
      | "RATE_LIMIT"
      | "UPSTREAM_ERROR"
      | "TIMEOUT"
      | "CIRCUIT_OPEN"
      | "STREAM_INTERRUPTED"
      | "INVALID_JSON",
    message: string,
    public readonly retryable: boolean,
    public readonly dispatched: boolean,
    public readonly streamPhase: StreamFailurePhase = "pre_request",
    public readonly tokensReceived = false,
    public readonly partialUsage?: NormalizedUsageMetadata,
  ) {
    super(message);
  }
}

export interface AiCompletionResult<T> {
  data: T;
  model: string;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  latencyMs: number;
  ttftMs?: number;
}

export function repairAndParseJson<T>(rawText: string, schema: z.ZodType<T>): T | null {
  let cleaned = rawText.trim();
  // Strip markdown code fences if present
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const tryParse = (str: string): T | null => {
    try {
      const parsed = JSON.parse(str);
      const res = schema.safeParse(parsed);
      return res.success ? res.data : null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  // Extract outermost {...}
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const sliced = cleaned.slice(firstBrace, lastBrace + 1).replace(/,\s*([}\]])/g, "$1");
    const repaired = tryParse(sliced);
    if (repaired) return repaired;
  }

  return null;
}

@Injectable()
export class AiProviderService {
  private readonly logger = new Logger(AiProviderService.name);
  private consecutiveFailures = 0;
  private circuitOpenUntil = 0;

  constructor(
    private readonly dbService: DatabaseService,
    private readonly geminiClient: ShopAiKeyGeminiService,
  ) {}

  getStatus() {
    const cfg = loadConfig();
    const geminiStatus = this.geminiClient.getStatus();
    return {
      mode: cfg.aiProviderMode,
      configured: cfg.aiProviderMode === "mock" || geminiStatus.configured,
      baseUrlConfigured: Boolean(cfg.shopAiKeyBaseUrl),
      apiKeyConfigured: geminiStatus.apiKeyConfigured,
      model: geminiStatus.cachedSelectedModel || cfg.shopAiKeyModel,
      deepModel: cfg.aiDeepModel,
      activeRequests: geminiStatus.activeRequests,
      maxConcurrency: cfg.shopAiKeyMaxConcurrency,
      circuitOpen: Date.now() < this.circuitOpenUntil,
      circuitOpenUntil:
        this.circuitOpenUntil > Date.now() ? new Date(this.circuitOpenUntil).toISOString() : null,
      consecutiveFailures: this.consecutiveFailures,
    };
  }

  private recordFailure() {
    const cfg = loadConfig();
    this.consecutiveFailures++;
    if (this.consecutiveFailures >= cfg.aiCircuitBreakerThreshold) {
      this.circuitOpenUntil = Date.now() + cfg.aiCircuitBreakerCooldownMs;
      this.logger.warn(
        `AI circuit breaker opened for ${cfg.aiCircuitBreakerCooldownMs}ms after ${this.consecutiveFailures} failures`,
      );
    }
  }

  private recordSuccess() {
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = 0;
  }

  async logUsage(entry: {
    userId?: string | null;
    jobId?: string | null;
    operation: string;
    model: string;
    cacheHit: boolean;
    status: "success" | "error" | "timeout" | "circuit_open" | "cache_hit";
    inputTokens?: number;
    outputTokens?: number;
    reasoningTokens?: number;
    latencyMs?: number;
    errorCode?: string | null;
  }) {
    if (!this.dbService.isConfigured) return;
    const cfg = loadConfig();
    const inTok = entry.inputTokens ?? 0;
    const outTok = entry.outputTokens ?? 0;
    const cost =
      (inTok / 1_000_000) * cfg.aiInputCostPer1M + (outTok / 1_000_000) * cfg.aiOutputCostPer1M;

    try {
      await this.dbService.db.insert(aiUsageLogs).values({
        userId: entry.userId ?? null,
        jobId: entry.jobId ?? null,
        operation: entry.operation,
        model: entry.model,
        cacheHit: entry.cacheHit,
        status: entry.status,
        inputTokens: inTok,
        outputTokens: outTok,
        reasoningTokens: entry.reasoningTokens ?? 0,
        totalTokens: inTok + outTok + (entry.reasoningTokens ?? 0),
        estimatedCostUsd: cost.toFixed(6),
        latencyMs: entry.latencyMs ?? 0,
        errorCode: entry.errorCode ?? null,
      });
    } catch (err) {
      this.logger.warn(`Failed to write ai_usage_logs: ${String(err)}`);
    }
  }

  private buildMockResponse<T>(operation: string, userPrompt: string, schema: z.ZodType<T>): T {
    if (operation === "test_connection") {
      return schema.parse({ ok: true });
    }
    if (operation === "explain_error") {
      return schema.parse({
        explanation:
          "Lỗi này liên quan đến sự phù hợp giữa từ/thì và ngữ cảnh câu. Hãy kiểm tra lại dạng từ hoặc giới từ đi kèm.",
        rule_tip: "Kiểm tra chủ ngữ, thì động từ và collocation trước khi nộp bài.",
      });
    }
    if (operation === "sample_essay") {
      return schema.parse({
        target_band: 7.5,
        essay:
          "In contemporary society, this topic continues to generate considerable debate among educators, policymakers, and citizens alike. While differing perspectives exist, a balanced approach that combines clear regulation with practical public support offers the most sustainable outcome.\n\nOn the one hand, proponents argue that structured intervention addresses root causes rather than merely treating symptoms. For instance, targeted investment in community resources and transparent standards consistently improves long-term participation and reduces unnecessary waste.\n\nOn the other hand, critics caution that overly rigid measures may create administrative burdens or unintended inequalities if implemented without local consultation. Therefore, phased implementation alongside public education is essential.\n\nIn conclusion, although valid concerns remain, thoughtful policy design backed by measurable accountability can deliver lasting social benefits.",
      });
    }

    // Fast / Deep grade mock
    const hasBelieveError = /people\s+believes/i.test(userPrompt);
    const base = {
      scores: { tr: 6.5, cc: 6.5, lr: 6.0, gra: 6.5 },
      comments: {
        tr: "Trả lời đúng trọng tâm đề bài và có quan điểm rõ ràng.",
        cc: "Bố cục đoạn hợp lý, có sử dụng từ nối cơ bản.",
        lr: "Từ vựng diễn đạt rõ ý, nên tăng thêm collocation học thuật.",
        gra: "Cấu trúc câu tương đối ổn, chú ý lỗi hòa hợp chủ-vị và mạo từ.",
      },
      summary:
        "Bài viết đạt mức khá, mạch ý rõ; cần cải thiện độ chính xác ngữ pháp và từ vựng học thuật.",
      errors: hasBelieveError
        ? [
            {
              code: "G" as const,
              original: "people believes",
              correction: "people believe",
              note: "Danh từ 'people' là số nhiều, động từ giữ nguyên.",
            },
          ]
        : [],
      tips: [
        "Phát triển thêm ví dụ cụ thể ở mỗi đoạn thân bài để nâng điểm Task Response.",
        "Thay thế các từ lặp bằng cụm từ học thuật (collocations) phù hợp ngữ cảnh.",
      ],
    };

    if (operation === "deep_grade") {
      return schema.parse({
        ...base,
        strengths: [
          "Mở bài nêu được vấn đề và lập trường rõ ràng.",
          "Các đoạn thân bài có sự phân tách ý hợp lý.",
        ],
        vocabulary_upgrades: [
          {
            original: "very important",
            suggestion: "pivotal / indispensable",
            note: "Tăng sắc thái học thuật cho luận điểm chính.",
          },
        ],
        paragraph_notes: [
          "Đoạn mở bài đi thẳng vào câu hỏi, có thể paraphrase đề bài tự nhiên hơn.",
          "Thân bài nên bổ sung câu kết nối làm rõ tác động thực tế.",
        ],
      });
    }

    return schema.parse(base);
  }

  private async handleProviderError(
    err: unknown,
    ctx: {
      userId?: string | null;
      jobId?: string | null;
      operation: string;
      model: string;
      latencyMs: number;
    },
  ): Promise<never> {
    if (err instanceof ShopAiKeyError) {
      if (err.code === "PROVIDER_ERROR" || err.code === "RATE_LIMIT" || err.code === "TIMEOUT") {
        this.recordFailure();
      }
      const mappedCode: AiProviderError["code"] =
        err.code === "AUTH_ERROR"
          ? "AUTH_ERROR"
          : err.code === "RATE_LIMIT"
            ? "RATE_LIMIT"
            : err.code === "TIMEOUT"
              ? "TIMEOUT"
              : err.code === "STREAM_INTERRUPTED"
                ? "STREAM_INTERRUPTED"
                : err.code === "MODEL_NOT_FOUND" || err.code === "NO_ELIGIBLE_MODEL"
                  ? "MODEL_NOT_FOUND"
                  : err.code === "INVALID_JSON" || err.code === "INVALID_SCHEMA"
                    ? "INVALID_JSON"
                    : err.code === "BAD_REQUEST"
                      ? "BAD_REQUEST"
                      : err.code === "MISSING_API_KEY"
                        ? "MISSING_CONFIG"
                        : "UPSTREAM_ERROR";

      const pUsage = err.partialUsage;
      void this.logUsage({
        userId: ctx.userId,
        jobId: ctx.jobId,
        operation: ctx.operation,
        model: err.options?.model || ctx.model,
        cacheHit: false,
        status: err.code === "TIMEOUT" ? "timeout" : "error",
        inputTokens: pUsage?.promptTokenCount ?? 0,
        outputTokens: pUsage?.candidatesTokenCount ?? 0,
        reasoningTokens: pUsage?.thoughtsTokenCount ?? 0,
        latencyMs: ctx.latencyMs,
        errorCode: err.code,
      });

      const phase: StreamFailurePhase =
        err.streamPhase ?? (err.dispatched ? "stream_connect" : "pre_request");
      throw new AiProviderError(
        mappedCode,
        err.message,
        false,
        err.dispatched,
        phase,
        err.tokensReceived,
        pUsage,
      );
    }

    this.recordFailure();
    throw new AiProviderError(
      "UPSTREAM_ERROR",
      err instanceof Error ? err.message : "Lỗi kết nối ShopAIKey Gemini API.",
      false,
      false,
      "stream_connect",
      false,
    );
  }

  private assertReadyForAiCall(params: {
    userId?: string | null;
    jobId?: string | null;
    operation: string;
    model: string;
  }) {
    const cfg = loadConfig();
    if (isPlaceholderApiKey(cfg.shopAiKeyApiKey) || !cfg.shopAiKeyBaseUrl) {
      throw new AiProviderError(
        "MISSING_CONFIG",
        "Chưa cấu hình SHOPAIKEY_API_KEY hoặc SHOPAIKEY_BASE_URL ở backend.",
        false,
        false,
      );
    }

    if (Date.now() < this.circuitOpenUntil) {
      void this.logUsage({
        userId: params.userId,
        jobId: params.jobId,
        operation: params.operation,
        model: params.model,
        cacheHit: false,
        status: "circuit_open",
        errorCode: "CIRCUIT_OPEN",
      });
      throw new AiProviderError(
        "CIRCUIT_OPEN",
        "Nhà cung cấp AI đang tạm gián đoạn. Hệ thống tự động ngắt kết nối tạm thời để bảo vệ ổn định.",
        false,
        false,
      );
    }
  }

  async completeJson<T>(params: {
    operation: "fast_grade" | "deep_grade" | "explain_error" | "sample_essay" | "test_connection";
    system: string;
    user: string;
    schema: z.ZodType<T>;
    model?: string;
    maxTokens?: number;
    maxConcurrency?: number;
    thinkingBudget?: number;
    userId?: string | null;
    jobId?: string | null;
  }): Promise<AiCompletionResult<T>> {
    const cfg = loadConfig();
    const model = params.model || cfg.aiModel;
    const maxTokens = params.maxTokens || cfg.aiFastMaxTokens;

    if (cfg.aiProviderMode === "mock") {
      const start = Date.now();
      const data = this.buildMockResponse(params.operation, params.user, params.schema);
      const latencyMs = Date.now() - start;
      const inTok = Math.ceil((params.system.length + params.user.length) / 4);
      void this.logUsage({
        userId: params.userId,
        jobId: params.jobId,
        operation: params.operation,
        model: "mock-local",
        cacheHit: false,
        status: "success",
        inputTokens: inTok,
        outputTokens: 120,
        latencyMs,
      });
      return {
        data,
        model: "mock-local",
        inputTokens: inTok,
        outputTokens: 120,
        reasoningTokens: 0,
        latencyMs,
        ttftMs: latencyMs,
      };
    }

    this.assertReadyForAiCall({
      userId: params.userId,
      jobId: params.jobId,
      operation: params.operation,
      model,
    });

    const startTime = Date.now();
    try {
      const res = await this.geminiClient.generateContentJson({
        systemInstruction: params.system,
        userPrompt: params.user,
        schema: params.schema,
        model: params.model,
        taskMode: params.operation === "deep_grade" ? "deep" : "quick",
        temperature: params.operation === "test_connection" ? 0 : 0.1,
        maxOutputTokens: maxTokens,
        responseMimeType: "application/json",
        thinkingBudget: params.thinkingBudget ?? 0,
      });

      this.recordSuccess();
      const inputTokens = res.usage.promptTokenCount;
      const outputTokens = res.usage.candidatesTokenCount;
      const reasoningTokens = res.usage.thoughtsTokenCount;

      void this.logUsage({
        userId: params.userId,
        jobId: params.jobId,
        operation: params.operation,
        model: res.model,
        cacheHit: false,
        status: "success",
        inputTokens,
        outputTokens,
        reasoningTokens,
        latencyMs: res.latencyMs,
      });

      return {
        data: res.data,
        model: res.model,
        inputTokens,
        outputTokens,
        reasoningTokens,
        latencyMs: res.latencyMs,
        ttftMs: res.ttftMs ?? res.latencyMs,
      };
    } catch (err) {
      return this.handleProviderError(err, {
        userId: params.userId,
        jobId: params.jobId,
        operation: params.operation,
        model,
        latencyMs: Date.now() - startTime,
      });
    }
  }

  async completeJsonStream<T>(params: {
    operation: "fast_grade" | "deep_grade";
    system: string;
    user: string;
    schema: z.ZodType<T>;
    model?: string;
    maxTokens?: number;
    thinkingBudget?: number;
    userId?: string | null;
    jobId?: string | null;
    onFirstChunk?: (ttftMs: number) => void;
    onPartialText?: (accumulatedText: string, elapsedMs: number) => void;
  }): Promise<AiCompletionResult<T>> {
    const cfg = loadConfig();
    const model = params.model || cfg.aiModel;
    const maxTokens = params.maxTokens || cfg.aiFastMaxTokens;

    if (cfg.aiProviderMode === "mock") {
      const start = Date.now();
      const data = this.buildMockResponse(params.operation, params.user, params.schema);
      const raw = JSON.stringify(data);
      const latencyMs = Date.now() - start;
      params.onFirstChunk?.(latencyMs);
      params.onPartialText?.(raw, latencyMs);
      const inTok = Math.ceil((params.system.length + params.user.length) / 4);
      void this.logUsage({
        userId: params.userId,
        jobId: params.jobId,
        operation: params.operation,
        model: "mock-local",
        cacheHit: false,
        status: "success",
        inputTokens: inTok,
        outputTokens: 120,
        latencyMs,
      });
      return {
        data,
        model: "mock-local",
        inputTokens: inTok,
        outputTokens: 120,
        reasoningTokens: 0,
        latencyMs,
        ttftMs: latencyMs,
      };
    }

    this.assertReadyForAiCall({
      userId: params.userId,
      jobId: params.jobId,
      operation: params.operation,
      model,
    });

    const startTime = Date.now();
    try {
      const res = await this.geminiClient.generateContentStreamJson({
        systemInstruction: params.system,
        userPrompt: params.user,
        schema: params.schema,
        model: params.model,
        taskMode: params.operation === "deep_grade" ? "deep" : "quick",
        temperature: 0.1,
        maxOutputTokens: maxTokens,
        responseMimeType: "application/json",
        thinkingBudget: params.thinkingBudget ?? 0,
        onFirstChunk: params.onFirstChunk,
        onPartialText: params.onPartialText,
      });

      this.recordSuccess();
      const inputTokens = res.usage.promptTokenCount;
      const outputTokens = res.usage.candidatesTokenCount;
      const reasoningTokens = res.usage.thoughtsTokenCount;

      void this.logUsage({
        userId: params.userId,
        jobId: params.jobId,
        operation: params.operation,
        model: res.model,
        cacheHit: false,
        status: "success",
        inputTokens,
        outputTokens,
        reasoningTokens,
        latencyMs: res.latencyMs,
      });

      return {
        data: res.data,
        model: res.model,
        inputTokens,
        outputTokens,
        reasoningTokens,
        latencyMs: res.latencyMs,
        ttftMs: res.ttftMs ?? res.latencyMs,
      };
    } catch (err) {
      return this.handleProviderError(err, {
        userId: params.userId,
        jobId: params.jobId,
        operation: params.operation,
        model,
        latencyMs: Date.now() - startTime,
      });
    }
  }

  async testConnection() {
    const schema = z.object({ ok: z.boolean() });
    return this.completeJson({
      operation: "test_connection",
      system: 'Reply with JSON only: {"ok":true}',
      user: "ping",
      schema,
      maxTokens: 20,
    });
  }
}
