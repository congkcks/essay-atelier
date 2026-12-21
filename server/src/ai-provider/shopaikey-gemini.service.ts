import { Injectable, Logger } from "@nestjs/common";
import { z } from "zod";
import { loadConfig } from "../config/env";
import {
  extractChatTextFromGeminiResponse,
  extractTextFromGeminiResponse,
  normalizeUsageMetadata,
  parseAndValidateGeminiJson,
} from "./gemini-response-parser";
import {
  isPlaceholderApiKey,
  maskApiKey,
  normalizeModelId,
  routeModelForTask,
  selectModelFromList,
  supportsThinkingBudgetConfig,
  type ModelTaskMode,
} from "./model-selector";
import {
  ShopAiKeyError,
  type GeminiChatCompletionResult,
  type GeminiCompletionResult,
  type GeminiGenerateContentRequest,
  type GeminiGenerateContentResponse,
  type GeminiModelInfo,
  type GeminiModelsListResponse,
  type ModelListResult,
  type NormalizedAiModel,
} from "./shopaikey-gemini.types";

interface CachedModelsEntry {
  models: GeminiModelInfo[];
  fetchedAt: string;
  expiresAt: number;
  httpStatus: number;
  latencyMs: number;
}

interface ModelCapabilityFlags {
  responseMimeType: boolean;
  responseSchema: boolean;
  thinkingConfig: boolean;
}

@Injectable()
export class ShopAiKeyGeminiService {
  private readonly logger = new Logger(ShopAiKeyGeminiService.name);
  private modelsCache: CachedModelsEntry | null = null;
  private readonly capabilitiesByModel = new Map<string, ModelCapabilityFlags>();
  private activeRequests = 0;
  private readonly waitQueue: Array<() => void> = [];
  private consecutiveFailures = 0;
  private circuitOpenUntil = 0;

  private get fetchFn(): typeof fetch {
    return globalThis.fetch;
  }

  getStatus() {
    const cfg = loadConfig();
    const apiKeyConfigured = !isPlaceholderApiKey(cfg.shopAiKeyApiKey);
    const cachedSelection = this.modelsCache
      ? selectModelFromList(this.modelsCache.models, cfg.shopAiKeyModel)
      : null;
    const circuitOpen = Date.now() < this.circuitOpenUntil;

    return {
      configured: apiKeyConfigured && Boolean(cfg.shopAiKeyBaseUrl),
      apiKeyConfigured,
      maskedApiKey: maskApiKey(cfg.shopAiKeyApiKey),
      baseUrl: cfg.shopAiKeyBaseUrl,
      configuredModel: cfg.shopAiKeyModel,
      timeoutMs: cfg.shopAiKeyTimeoutMs,
      maxConcurrency: cfg.shopAiKeyMaxConcurrency,
      activeRequests: this.activeRequests,
      modelsCacheValid: Boolean(this.modelsCache && Date.now() < this.modelsCache.expiresAt),
      cachedModelsCount: this.modelsCache?.models.length ?? 0,
      cachedSelectedModel: cachedSelection?.selectedModel?.id ?? null,
      cacheFetchedAt: this.modelsCache?.fetchedAt ?? null,
      cacheExpiresAt: this.modelsCache ? new Date(this.modelsCache.expiresAt).toISOString() : null,
      circuitOpen,
      circuitOpenUntil: circuitOpen ? new Date(this.circuitOpenUntil).toISOString() : null,
      consecutiveFailures: this.consecutiveFailures,
    };
  }

  clearCaches() {
    this.modelsCache = null;
    this.capabilitiesByModel.clear();
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = 0;
  }

  private assertCircuitClosed() {
    if (Date.now() < this.circuitOpenUntil) {
      throw new ShopAiKeyError(
        "CIRCUIT_OPEN",
        "Nhà cung cấp AI đang tạm gián đoạn do lỗi liên tiếp. Hệ thống tạm ngắt gọi AI để bảo vệ ổn định; các chức năng không cần AI vẫn hoạt động bình thường.",
        { dispatched: false },
      );
    }
  }

  private recordProviderFailure() {
    const cfg = loadConfig();
    this.consecutiveFailures++;
    if (this.consecutiveFailures >= cfg.aiCircuitBreakerThreshold) {
      this.circuitOpenUntil = Date.now() + cfg.aiCircuitBreakerCooldownMs;
      this.logger.warn(
        `ShopAIKey circuit breaker opened for ${cfg.aiCircuitBreakerCooldownMs}ms after ${this.consecutiveFailures} failures`,
      );
    }
  }

  private recordProviderSuccess() {
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = 0;
  }

  private assertApiKeyConfigured(): { apiKey: string; baseUrl: string } {
    const cfg = loadConfig();
    if (isPlaceholderApiKey(cfg.shopAiKeyApiKey)) {
      throw new ShopAiKeyError(
        "MISSING_API_KEY",
        "Chưa cấu hình SHOPAIKEY_API_KEY trong file .env. Vui lòng điền API key ShopAIKey trước khi kiểm tra hoặc chấm bài.",
        { dispatched: false },
      );
    }
    if (!cfg.shopAiKeyBaseUrl) {
      throw new ShopAiKeyError(
        "MISSING_API_KEY",
        "Chưa cấu hình SHOPAIKEY_BASE_URL (mặc định https://api.shopaikey.com).",
        { dispatched: false },
      );
    }
    return {
      apiKey: cfg.shopAiKeyApiKey,
      baseUrl: cfg.shopAiKeyBaseUrl,
    };
  }

  private async acquireSlot(maxConcurrency: number): Promise<void> {
    if (this.activeRequests < maxConcurrency) {
      this.activeRequests++;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waitQueue.push(resolve);
    });
    this.activeRequests++;
  }

  private releaseSlot(): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    const next = this.waitQueue.shift();
    if (next) next();
  }

  private parseRetryAfterSeconds(headerValue: string | null): number | undefined {
    if (!headerValue) return undefined;
    const asNumber = Number(headerValue.trim());
    if (Number.isFinite(asNumber) && asNumber >= 0) return Math.ceil(asNumber);
    const parsedDate = Date.parse(headerValue);
    if (Number.isFinite(parsedDate)) {
      const diffSec = Math.ceil((parsedDate - Date.now()) / 1000);
      return diffSec > 0 ? diffSec : 0;
    }
    return undefined;
  }

  private mapHttpError(
    status: number,
    bodyText: string,
    model?: string,
    retryAfterHeader?: string | null,
  ): ShopAiKeyError {
    const safeDetail = bodyText.slice(0, 300);
    const lower = safeDetail.toLowerCase();

    if (status === 402 || (lower.includes("credit") && (status === 403 || status === 429))) {
      return new ShopAiKeyError(
        "PAYMENT_REQUIRED",
        `ShopAIKey báo lỗi thanh toán hoặc hết credit (HTTP ${status}).`,
        { httpStatus: status, dispatched: true, model, detail: safeDetail },
      );
    }
    if (status === 401 || status === 403) {
      return new ShopAiKeyError(
        "AUTH_ERROR",
        `Lỗi xác thực hoặc không có quyền truy cập ShopAIKey (HTTP ${status}).`,
        { httpStatus: status, dispatched: true, model, detail: safeDetail },
      );
    }
    if (status === 404) {
      return new ShopAiKeyError(
        "MODEL_NOT_FOUND",
        model
          ? `Model "${model}" hoặc endpoint không tồn tại trên ShopAIKey (HTTP 404).`
          : `Endpoint ShopAIKey không tồn tại (HTTP 404).`,
        { httpStatus: status, dispatched: true, model, detail: safeDetail },
      );
    }
    if (status === 429) {
      const retryAfterSeconds = this.parseRetryAfterSeconds(retryAfterHeader ?? null);
      const retryHint =
        retryAfterSeconds !== undefined ? ` Vui lòng thử lại sau ${retryAfterSeconds}s.` : "";
      return new ShopAiKeyError(
        "RATE_LIMIT",
        `Vượt giới hạn request hoặc quota trên ShopAIKey (HTTP 429).${retryHint}`,
        { httpStatus: status, dispatched: true, model, detail: safeDetail, retryAfterSeconds },
      );
    }
    if (status >= 500) {
      return new ShopAiKeyError(
        "PROVIDER_ERROR",
        `ShopAIKey hoặc Gemini provider đang gặp sự cố (HTTP ${status}).`,
        { httpStatus: status, dispatched: true, model, detail: safeDetail },
      );
    }
    return new ShopAiKeyError(
      "BAD_REQUEST",
      `Yêu cầu gửi tới ShopAIKey không hợp lệ (HTTP ${status}).`,
      { httpStatus: status, dispatched: true, model, detail: safeDetail },
    );
  }

  async listModels(options?: {
    forceRefresh?: boolean;
    requestedModel?: string;
  }): Promise<ModelListResult> {
    const cfg = loadConfig();
    const { apiKey, baseUrl } = this.assertApiKeyConfigured();
    const targetModel = options?.requestedModel?.trim() || cfg.shopAiKeyModel;

    if (!options?.forceRefresh && this.modelsCache && Date.now() < this.modelsCache.expiresAt) {
      const selected = selectModelFromList(this.modelsCache.models, targetModel);
      return {
        ...selected,
        fromCache: true,
        fetchedAt: this.modelsCache.fetchedAt,
        httpStatus: this.modelsCache.httpStatus,
        latencyMs: this.modelsCache.latencyMs,
      };
    }

    const endpoint = `${baseUrl}/v1beta/models`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.shopAiKeyTimeoutMs);
    const startTime = Date.now();

    try {
      const res = await this.fetchFn(endpoint, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - startTime;

      if (!res.ok) {
        const errText = await res.text();
        throw this.mapHttpError(res.status, errText, undefined, res.headers.get("retry-after"));
      }

      const json = (await res.json()) as GeminiModelsListResponse;
      const rawModels = Array.isArray(json.models) ? json.models : [];
      const fetchedAt = new Date().toISOString();

      this.modelsCache = {
        models: rawModels,
        fetchedAt,
        expiresAt: Date.now() + cfg.shopAiKeyModelsCacheTtlMs,
        httpStatus: res.status,
        latencyMs,
      };

      const selected = selectModelFromList(rawModels, targetModel);
      return {
        ...selected,
        fromCache: false,
        fetchedAt,
        httpStatus: res.status,
        latencyMs,
      };
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof ShopAiKeyError) throw err;

      if (err instanceof Error && err.name === "AbortError") {
        throw new ShopAiKeyError(
          "TIMEOUT",
          `Kết nối tới ${endpoint} bị timeout sau ${cfg.shopAiKeyTimeoutMs}ms.`,
          { dispatched: true },
        );
      }

      throw new ShopAiKeyError(
        "NETWORK_ERROR",
        `Lỗi kết nối mạng tới ShopAIKey: ${err instanceof Error ? err.message : String(err)}`,
        { dispatched: false },
      );
    }
  }

  async resolveModel(
    requestedModel?: string,
    taskMode: ModelTaskMode = "quick",
  ): Promise<{
    model: NormalizedAiModel;
    selectionReason: string;
    fromCache: boolean;
  }> {
    const cfg = loadConfig();
    const target = requestedModel?.trim() || cfg.shopAiKeyModel;
    const listRes = await this.listModels({ requestedModel: target });
    const routed = routeModelForTask({
      rawModels: this.modelsCache?.models ?? [],
      configuredModel: cfg.shopAiKeyModel,
      taskMode,
      requestedModel: target,
      deepModel: cfg.aiDeepModel,
    });

    if (listRes.models.length === 0) {
      throw new ShopAiKeyError(
        "NO_ELIGIBLE_MODEL",
        "ShopAIKey trả về danh sách model trống. Không có model nào khả dụng để sử dụng.",
        { dispatched: false },
      );
    }

    if (!routed.selectedModel) {
      if (target.toLowerCase() === "auto") {
        throw new ShopAiKeyError("NO_ELIGIBLE_MODEL", routed.selectionReason, {
          dispatched: false,
        });
      }
      const normalized = normalizeModelId(target);
      const existsButUnsupported = routed.models.find(
        (m) => m.id.toLowerCase() === normalized.toLowerCase(),
      );
      if (existsButUnsupported && !existsButUnsupported.supportsGenerateContent) {
        throw new ShopAiKeyError("MODEL_UNSUPPORTED", routed.selectionReason, {
          dispatched: false,
          model: existsButUnsupported.id,
        });
      }
      throw new ShopAiKeyError("MODEL_NOT_FOUND", routed.selectionReason, {
        dispatched: false,
        model: normalized,
      });
    }

    return {
      model: routed.selectedModel,
      selectionReason: routed.selectionReason,
      fromCache: listRes.fromCache,
    };
  }

  private getCapabilities(modelId: string): ModelCapabilityFlags {
    const existing = this.capabilitiesByModel.get(modelId);
    if (existing) return existing;
    const initial: ModelCapabilityFlags = {
      responseMimeType: true,
      responseSchema: true,
      thinkingConfig: supportsThinkingBudgetConfig(modelId),
    };
    this.capabilitiesByModel.set(modelId, initial);
    return initial;
  }

  private buildJsonRequestBody(
    modelId: string,
    caps: ModelCapabilityFlags,
    params: {
      systemInstruction?: string;
      userPrompt: string;
      temperature?: number;
      maxOutputTokens?: number;
      responseMimeType?: string;
      responseSchema?: Record<string, unknown>;
      thinkingBudget?: number;
    },
  ): GeminiGenerateContentRequest {
    const cfg = loadConfig();
    const generationConfig: NonNullable<GeminiGenerateContentRequest["generationConfig"]> = {
      temperature: params.temperature ?? 0.1,
      maxOutputTokens: params.maxOutputTokens ?? cfg.gradingMaxOutputTokens,
    };

    if (params.responseMimeType && caps.responseMimeType) {
      generationConfig.responseMimeType = params.responseMimeType;
    }
    if (params.responseSchema && caps.responseSchema && caps.responseMimeType) {
      generationConfig.responseSchema = params.responseSchema;
    }
    if (
      typeof params.thinkingBudget === "number" &&
      caps.thinkingConfig &&
      supportsThinkingBudgetConfig(modelId)
    ) {
      generationConfig.thinkingConfig = { thinkingBudget: params.thinkingBudget };
    }

    const body: GeminiGenerateContentRequest = {
      contents: [{ role: "user", parts: [{ text: params.userPrompt }] }],
      generationConfig,
    };
    if (params.systemInstruction) {
      body.systemInstruction = { parts: [{ text: params.systemInstruction }] };
    }
    return body;
  }

  private tryAdjustCapabilitiesOn400(
    modelId: string,
    caps: ModelCapabilityFlags,
    errText: string,
  ): boolean {
    const lowerErr = errText.toLowerCase();
    let adjusted = false;
    if (
      caps.responseSchema &&
      (lowerErr.includes("responseschema") || lowerErr.includes("response_schema"))
    ) {
      caps.responseSchema = false;
      adjusted = true;
    }
    if (
      caps.responseMimeType &&
      (lowerErr.includes("responsemimetype") || lowerErr.includes("response_mime_type"))
    ) {
      caps.responseMimeType = false;
      caps.responseSchema = false;
      adjusted = true;
    }
    if (
      caps.thinkingConfig &&
      (lowerErr.includes("thinkingconfig") ||
        lowerErr.includes("thinking_config") ||
        lowerErr.includes("thinkingbudget") ||
        lowerErr.includes("thinking"))
    ) {
      caps.thinkingConfig = false;
      adjusted = true;
    }
    if (adjusted) {
      this.logger.warn(
        `Model ${modelId} rejected optional generationConfig fields; retrying once with compatible payload`,
      );
    }
    return adjusted;
  }

  async generateContentJson<T>(params: {
    systemInstruction?: string;
    userPrompt: string;
    schema: z.ZodType<T>;
    model?: string;
    taskMode?: ModelTaskMode;
    temperature?: number;
    maxOutputTokens?: number;
    responseMimeType?: string;
    responseSchema?: Record<string, unknown>;
    thinkingBudget?: number;
  }): Promise<GeminiCompletionResult<T>> {
    const cfg = loadConfig();
    const { apiKey, baseUrl } = this.assertApiKeyConfigured();
    this.assertCircuitClosed();
    const resolved = await this.resolveModel(params.model, params.taskMode ?? "quick");
    const modelId = resolved.model.id;

    await this.acquireSlot(cfg.shopAiKeyMaxConcurrency);
    const startTime = Date.now();
    let compatibilityFallbackUsed = false;

    try {
      const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
      const caps = this.getCapabilities(modelId);

      // Allow 1 HTTP 400 compatibility adjustment, plus 1 transient retry for 5xx/network errors
      let transientRetries = 0;
      for (let attempt = 1; attempt <= 3; attempt++) {
        const body = this.buildJsonRequestBody(modelId, caps, params);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), cfg.shopAiKeyTimeoutMs);
        const callStart = Date.now();

        try {
          const res = await this.fetchFn(endpoint, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
          clearTimeout(timer);
          const providerCallMs = Date.now() - callStart;

          if (!res.ok) {
            const errText = await res.text();
            if (res.status === 400 && !compatibilityFallbackUsed) {
              if (this.tryAdjustCapabilitiesOn400(modelId, caps, errText)) {
                compatibilityFallbackUsed = true;
                continue;
              }
            }

            if ((res.status >= 500 || res.status === 429) && transientRetries < Math.min(1, cfg.aiMaxRetries)) {
              transientRetries++;
              await new Promise((r) => setTimeout(r, 350));
              continue;
            }

            const mapped = this.mapHttpError(
              res.status,
              errText,
              modelId,
              res.headers.get("retry-after"),
            );
            if (mapped.code === "PROVIDER_ERROR" || mapped.code === "RATE_LIMIT") {
              this.recordProviderFailure();
            }
            throw mapped;
          }

          const parseStart = Date.now();
          const payload = (await res.json()) as GeminiGenerateContentResponse;
          const { text, finishReason } = extractTextFromGeminiResponse(payload, modelId);
          const data = parseAndValidateGeminiJson(text, params.schema, modelId, finishReason);
          const usage = normalizeUsageMetadata(payload.usageMetadata);
          const responseParseMs = Date.now() - parseStart;
          const latencyMs = Date.now() - startTime;

          this.recordProviderSuccess();

          return {
            data,
            rawText: text,
            model: modelId,
            httpStatus: res.status,
            latencyMs,
            ttftMs: latencyMs,
            providerCallMs,
            responseParseMs,
            finishReason,
            usage,
            compatibilityFallbackUsed,
          };
        } catch (err) {
          clearTimeout(timer);
          if (err instanceof ShopAiKeyError) throw err;

          if (!(err instanceof Error && err.name === "AbortError") && transientRetries < 1) {
            transientRetries++;
            await new Promise((r) => setTimeout(r, 300));
            continue;
          }

          this.recordProviderFailure();

          if (err instanceof Error && err.name === "AbortError") {
            throw new ShopAiKeyError(
              "TIMEOUT",
              `Yêu cầu generateContent tới model "${modelId}" vượt quá thời gian chờ (${cfg.shopAiKeyTimeoutMs}ms).`,
              { dispatched: true, model: modelId },
            );
          }

          throw new ShopAiKeyError(
            "NETWORK_ERROR",
            `Lỗi kết nối mạng khi gọi generateContent: ${err instanceof Error ? err.message : String(err)}`,
            { dispatched: false, model: modelId },
          );
        }
      }

      throw new ShopAiKeyError("BAD_REQUEST", "Không thể thực hiện yêu cầu generateContent.", {
        dispatched: true,
        model: modelId,
      });
    } finally {
      this.releaseSlot();
    }
  }

  /**
   * Streams Gemini JSON output via ShopAIKey `:streamGenerateContent?alt=sse`, firing
   * real-time callbacks as chunks arrive, and transparently handles non-SSE JSON responses
   * or falls back to `:generateContent` if a stream terminates cleanly before completion.
   */
  async generateContentStreamJson<T>(params: {
    systemInstruction?: string;
    userPrompt: string;
    schema: z.ZodType<T>;
    model?: string;
    taskMode?: ModelTaskMode;
    temperature?: number;
    maxOutputTokens?: number;
    responseMimeType?: string;
    responseSchema?: Record<string, unknown>;
    thinkingBudget?: number;
    onFirstChunk?: (ttftMs: number) => void;
    onPartialText?: (accumulatedText: string, elapsedMs: number) => void;
  }): Promise<GeminiCompletionResult<T>> {
    const cfg = loadConfig();
    const { apiKey, baseUrl } = this.assertApiKeyConfigured();
    this.assertCircuitClosed();
    const resolved = await this.resolveModel(params.model, params.taskMode ?? "quick");
    const modelId = resolved.model.id;

    await this.acquireSlot(cfg.shopAiKeyMaxConcurrency);
    const startTime = Date.now();
    let compatibilityFallbackUsed = false;
    let shouldFallbackToSync = false;

    try {
      const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`;
      const caps = this.getCapabilities(modelId);

      for (let attempt = 1; attempt <= 2; attempt++) {
        const body = this.buildJsonRequestBody(modelId, caps, params);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), cfg.shopAiKeyTimeoutMs);
        const callStart = Date.now();
        let httpConnected = false;
        let tokensReceived = false;
        let lastUsage: GeminiGenerateContentResponse["usageMetadata"] | undefined;

        try {
          const res = await this.fetchFn(endpoint, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
              Accept: "text/event-stream, application/json",
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          });

          if (!res.ok) {
            clearTimeout(timer);
            const errText = await res.text();
            if (res.status === 400 && attempt === 1) {
              if (this.tryAdjustCapabilitiesOn400(modelId, caps, errText)) {
                compatibilityFallbackUsed = true;
                continue;
              }
            }
            if (res.status === 404 || res.status === 405 || res.status === 501) {
              shouldFallbackToSync = true;
              break;
            }
            const mapped = this.mapHttpError(
              res.status,
              errText,
              modelId,
              res.headers.get("retry-after"),
            );
            if (mapped.code === "PROVIDER_ERROR" || mapped.code === "RATE_LIMIT") {
              this.recordProviderFailure();
            }
            throw new ShopAiKeyError(mapped.code, mapped.message, {
              ...mapped.options,
              streamPhase: "stream_connect",
              tokensReceived: false,
            });
          }

          // Stream HTTP 200 accepted by provider: from this point on, NEVER auto-fallback to avoid double billing.
          httpConnected = true;

          const contentType = (res.headers.get("content-type") || "").toLowerCase();
          if (!res.body || (!contentType.includes("text/event-stream") && contentType.includes("application/json"))) {
            clearTimeout(timer);
            const providerCallMs = Date.now() - callStart;
            const parseStart = Date.now();
            const payload = (await res.json()) as GeminiGenerateContentResponse;
            lastUsage = payload.usageMetadata;
            tokensReceived = true;
            const { text, finishReason } = extractTextFromGeminiResponse(payload, modelId);
            const ttftMs = Date.now() - startTime;
            params.onFirstChunk?.(ttftMs);
            params.onPartialText?.(text, ttftMs);
            const data = parseAndValidateGeminiJson(text, params.schema, modelId, finishReason);
            const usage = normalizeUsageMetadata(lastUsage);
            const responseParseMs = Date.now() - parseStart;
            const latencyMs = Date.now() - startTime;
            this.recordProviderSuccess();
            return {
              data,
              rawText: text,
              model: modelId,
              httpStatus: res.status,
              latencyMs,
              ttftMs,
              providerCallMs,
              responseParseMs,
              finishReason,
              usage,
              compatibilityFallbackUsed,
            };
          }

          // Parse SSE stream progressively
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let accumulatedText = "";
          let finishReason = "UNKNOWN";
          let ttftMs: number | undefined;
          let blockedReason: string | undefined;

          try {
            while (true) {
              const { value, done } = await reader.read();
              // Flush the decoder and process an unterminated last data line at EOF.
              buffer += done ? decoder.decode() + "\n" : decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() ?? "";

              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed.startsWith("data:")) continue;
                const dataStr = trimmed.slice(5).trim();
                if (!dataStr || dataStr === "[DONE]") continue;
                try {
                  const chunk = JSON.parse(dataStr) as GeminiGenerateContentResponse;
                  if (chunk.promptFeedback?.blockReason) {
                    blockedReason = chunk.promptFeedback.blockReason;
                  }
                  const cand = chunk.candidates?.[0];
                  if (cand?.finishReason) finishReason = cand.finishReason;
                  if (chunk.usageMetadata) {
                    lastUsage = chunk.usageMetadata;
                    tokensReceived = true;
                  }
                  const partText = (cand?.content?.parts ?? [])
                    .filter((p) => !p.thought && typeof p.text === "string")
                    .map((p) => p.text as string)
                    .join("");
                  if (partText) {
                    tokensReceived = true;
                    accumulatedText += partText;
                    const nowMs = Date.now() - startTime;
                    if (ttftMs === undefined) {
                      ttftMs = nowMs;
                      params.onFirstChunk?.(ttftMs);
                    }
                    params.onPartialText?.(accumulatedText, nowMs);
                  }
                } catch {
                  // Ignore partial non-JSON SSE heartbeat/comment lines
                }
              }
              if (done) break;
            }
          } finally {
            clearTimeout(timer);
          }

          const providerCallMs = Date.now() - callStart;
          if (blockedReason) {
            throw new ShopAiKeyError(
              "SAFETY_BLOCKED",
              `Yêu cầu bị chặn bởi bộ lọc an toàn của provider (${blockedReason}).`,
              {
                dispatched: true,
                model: modelId,
                finishReason: blockedReason,
                streamPhase: tokensReceived ? "mid_stream" : "stream_connect",
                tokensReceived,
                partialUsage: normalizeUsageMetadata(lastUsage),
              },
            );
          }

          const parseStart = Date.now();
          const data = parseAndValidateGeminiJson(accumulatedText, params.schema, modelId, finishReason);
          const usage = normalizeUsageMetadata(lastUsage);
          const responseParseMs = Date.now() - parseStart;
          const latencyMs = Date.now() - startTime;

          this.recordProviderSuccess();

          return {
            data,
            rawText: accumulatedText,
            model: modelId,
            httpStatus: res.status,
            latencyMs,
            ttftMs: ttftMs ?? latencyMs,
            providerCallMs,
            responseParseMs,
            finishReason,
            usage,
            compatibilityFallbackUsed,
          };
        } catch (err) {
          clearTimeout(timer);
          const partialUsage = lastUsage ? normalizeUsageMetadata(lastUsage) : undefined;
          const failurePhase = tokensReceived ? "mid_stream" : "stream_connect";

          if (err instanceof ShopAiKeyError) {
            // Preserve accurate stream phase & partial token usage; NEVER re-bill by falling back after stream accepted
            throw new ShopAiKeyError(err.code, err.message, {
              ...err.options,
              dispatched: err.options?.dispatched ?? httpConnected,
              model: err.options?.model ?? modelId,
              streamPhase: err.options?.streamPhase ?? failurePhase,
              tokensReceived: err.options?.tokensReceived ?? tokensReceived,
              partialUsage: err.options?.partialUsage ?? partialUsage,
            });
          }

          this.recordProviderFailure();

          if (err instanceof Error && err.name === "AbortError") {
            throw new ShopAiKeyError(
              "TIMEOUT",
              `Yêu cầu streamGenerateContent tới model "${modelId}" vượt quá thời gian chờ (${cfg.shopAiKeyTimeoutMs}ms).`,
              {
                dispatched: true,
                model: modelId,
                streamPhase: failurePhase,
                tokensReceived,
                partialUsage,
              },
            );
          }

          // Stream broke mid-transfer after server accepted stream -> fail safely without double-billing fallback
          if (httpConnected || tokensReceived) {
            throw new ShopAiKeyError(
              "STREAM_INTERRUPTED",
              `Luồng phản hồi AI bị gián đoạn giữa chừng sau khi kết nối: ${err instanceof Error ? err.message : String(err)}`,
              {
                dispatched: true,
                model: modelId,
                streamPhase: "mid_stream",
                tokensReceived,
                partialUsage,
              },
            );
          }

          // Pre-connect failure (before stream HTTP 200) can safely fall back once to standard endpoint
          if (attempt === 1) {
            shouldFallbackToSync = true;
            break;
          }

          throw new ShopAiKeyError(
            "NETWORK_ERROR",
            `Lỗi kết nối mạng khi stream từ ShopAIKey: ${err instanceof Error ? err.message : String(err)}`,
            { dispatched: false, model: modelId, streamPhase: "stream_connect", tokensReceived: false },
          );
        }
      }
    } finally {
      this.releaseSlot();
    }

    if (shouldFallbackToSync) {
      this.logger.warn(`SSE stream fallback to standard generateContent on model ${modelId}`);
      return this.generateContentJson(params);
    }

    throw new ShopAiKeyError("BAD_REQUEST", "Không thể thực hiện yêu cầu streamGenerateContent.", {
      dispatched: true,
      model: modelId,
    });
  }

  async generateContentText(params: {
    systemInstruction?: string;
    contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>;
    model?: string;
    temperature?: number;
    maxOutputTokens?: number;
  }): Promise<GeminiChatCompletionResult> {
    const cfg = loadConfig();
    const { apiKey, baseUrl } = this.assertApiKeyConfigured();
    this.assertCircuitClosed();
    const resolved = await this.resolveModel(params.model, "quick");
    const modelId = resolved.model.id;

    await this.acquireSlot(cfg.shopAiKeyMaxConcurrency);
    const startTime = Date.now();

    try {
      const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
      const body: GeminiGenerateContentRequest = {
        contents: params.contents,
        generationConfig: {
          temperature: params.temperature ?? cfg.aiTemperature,
          maxOutputTokens: params.maxOutputTokens ?? cfg.aiMaxOutputTokens,
        },
      };
      if (params.systemInstruction?.trim()) {
        body.systemInstruction = { parts: [{ text: params.systemInstruction.trim() }] };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), cfg.shopAiKeyTimeoutMs);
      const callStart = Date.now();

      try {
        const res = await this.fetchFn(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        clearTimeout(timer);
        const providerCallMs = Date.now() - callStart;

        if (!res.ok) {
          const errText = await res.text();
          const mapped = this.mapHttpError(
            res.status,
            errText,
            modelId,
            res.headers.get("retry-after"),
          );
          if (mapped.code === "PROVIDER_ERROR" || mapped.code === "RATE_LIMIT") {
            this.recordProviderFailure();
          }
          throw mapped;
        }

        const payload = (await res.json()) as GeminiGenerateContentResponse;
        const { text, finishReason } = extractChatTextFromGeminiResponse(payload, modelId);
        const usage = normalizeUsageMetadata(payload.usageMetadata);
        const latencyMs = Date.now() - startTime;

        this.recordProviderSuccess();

        return {
          text,
          model: modelId,
          httpStatus: res.status,
          latencyMs,
          providerCallMs,
          finishReason,
          generateContentCalls: 1,
          usage,
          debug: {
            endpoint,
            requestBody: body,
            responseBody: {
              modelVersion: payload.modelVersion,
              finishReason,
              usageMetadata: payload.usageMetadata,
              candidatesCount: Array.isArray(payload.candidates) ? payload.candidates.length : 0,
              replyPreview: text.slice(0, 500),
            },
          },
        };
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof ShopAiKeyError) throw err;

        this.recordProviderFailure();

        if (err instanceof Error && err.name === "AbortError") {
          throw new ShopAiKeyError(
            "TIMEOUT",
            `Yêu cầu generateContent tới model "${modelId}" vượt quá thời gian chờ (${cfg.shopAiKeyTimeoutMs}ms).`,
            { dispatched: true, model: modelId },
          );
        }

        throw new ShopAiKeyError(
          "NETWORK_ERROR",
          `Lỗi kết nối mạng khi gọi generateContent: ${err instanceof Error ? err.message : String(err)}`,
          { dispatched: false, model: modelId },
        );
      }
    } finally {
      this.releaseSlot();
    }
  }
}

export { ShopAiKeyGeminiService as ShopAIKeyProvider };
