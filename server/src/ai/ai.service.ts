import { BadRequestException, Inject, Injectable, Logger } from "@nestjs/common";
import { AiTelemetryService } from "../ai-provider/ai-telemetry.service";
import { ShopAiKeyGeminiService } from "../ai-provider/shopaikey-gemini.service";
import {
  ShopAiKeyError,
  type GeminiGenerateContentRequest,
  type NormalizedUsageMetadata,
} from "../ai-provider/shopaikey-gemini.types";
import { mapShopAiKeyErrorToHttpException } from "../ai-provider/shopaikey-http-error.util";
import { loadConfig } from "../config/env";
import { TOPIC_REPOSITORY, type ITopicRepository } from "../dataset/topic.repository";

export const AI_CHAT_MAX_MESSAGE_CHARS = 12_000;
export const AI_CHAT_MAX_HISTORY_TURNS = 6;
export const AI_CHAT_MAX_HISTORY_CHARS = 6_000;
export const AI_CHAT_SYSTEM_INSTRUCTION =
  "You are a concise, accurate English writing assistant and IELTS Writing tutor. Reply clearly and concisely in the user's language.";

export interface ChatHistoryTurn {
  role: "user" | "model";
  text: string;
}

export interface AiChatResult {
  ok: true;
  reply: string;
  model: string;
  mode: "single" | "conversation";
  httpStatus: number;
  latencyMs: number;
  providerCallMs: number;
  finishReason: string;
  generateContentCalls: number;
  historyTurnsSent: number;
  usage: NormalizedUsageMetadata;
  debug?: {
    endpoint: string;
    requestBody: GeminiGenerateContentRequest;
    responseBody: Record<string, unknown>;
  };
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly provider: ShopAiKeyGeminiService,
    private readonly telemetryService: AiTelemetryService,
    @Inject(TOPIC_REPOSITORY) private readonly topicRepository: ITopicRepository,
  ) {}

  getStatus() {
    const cfg = loadConfig();
    const providerStatus = this.provider.getStatus();
    return {
      environment: cfg.nodeEnv,
      aiPlaygroundEnabled: cfg.aiTestPageEnabled,
      configured: cfg.aiProviderMode === "mock" || providerStatus.configured,
      apiKeyConfigured: providerStatus.apiKeyConfigured,
      maskedApiKey: providerStatus.maskedApiKey,
      baseUrl: providerStatus.baseUrl,
      configuredModel: providerStatus.configuredModel,
      cachedSelectedModel: providerStatus.cachedSelectedModel,
      modelsCacheValid: providerStatus.modelsCacheValid,
      cachedModelsCount: providerStatus.cachedModelsCount,
      cacheFetchedAt: providerStatus.cacheFetchedAt,
      timeoutMs: cfg.shopAiKeyTimeoutMs,
      maxOutputTokens: cfg.aiMaxOutputTokens,
      temperature: cfg.aiTemperature,
      maxConcurrency: cfg.shopAiKeyMaxConcurrency,
      maxRetries: cfg.aiMaxRetries,
      activeRequests: providerStatus.activeRequests,
      circuitOpen: providerStatus.circuitOpen,
      limits: {
        maxMessageChars: AI_CHAT_MAX_MESSAGE_CHARS,
        maxHistoryTurns: AI_CHAT_MAX_HISTORY_TURNS,
        maxHistoryChars: AI_CHAT_MAX_HISTORY_CHARS,
      },
      configGuide: {
        envFile: ".env",
        apiKeyVariable: "SHOPAIKEY_API_KEY",
      },
    };
  }

  async listModels(options?: { forceRefresh?: boolean; model?: string }) {
    try {
      const res = await this.provider.listModels({
        forceRefresh: options?.forceRefresh,
        requestedModel: options?.model,
      });
      return {
        ok: true,
        ...res,
        eligibleModelsCount: res.models.filter((m) => m.supportsGenerateContent).length,
      };
    } catch (err) {
      if (err instanceof ShopAiKeyError) {
        throw mapShopAiKeyErrorToHttpException(err, { generateContentCalls: 0 });
      }
      throw err;
    }
  }

  async testConnection(options?: { model?: string; ping?: boolean }) {
    try {
      const listRes = await this.provider.listModels({
        forceRefresh: true,
        requestedModel: options?.model,
      });

      let pingResult: {
        ok: boolean;
        model: string;
        httpStatus: number;
        latencyMs: number;
        finishReason: string;
        usage: NormalizedUsageMetadata;
      } | null = null;

      if (options?.ping && listRes.selectedModel) {
        const gen = await this.provider.generateContentText({
          systemInstruction: "Reply with OK.",
          contents: [{ role: "user", parts: [{ text: "OK" }] }],
          model: listRes.selectedModel.id,
          temperature: 0,
          maxOutputTokens: 24,
        });
        pingResult = {
          ok: true,
          model: gen.model,
          httpStatus: gen.httpStatus,
          latencyMs: gen.latencyMs,
          finishReason: gen.finishReason,
          usage: gen.usage,
        };
      }

      return {
        ok: true,
        httpStatus: listRes.httpStatus ?? 200,
        latencyMs: listRes.latencyMs ?? 0,
        fromCache: listRes.fromCache,
        fetchedAt: listRes.fetchedAt,
        totalModels: listRes.models.length,
        eligibleModelsCount: listRes.models.filter((m) => m.supportsGenerateContent).length,
        selectionMode: listRes.selectionMode,
        selectionReason: listRes.selectionReason,
        selectedModel: listRes.selectedModel,
        models: listRes.models,
        ...(pingResult ? { ping: pingResult } : {}),
      };
    } catch (err) {
      if (err instanceof ShopAiKeyError) {
        throw mapShopAiKeyErrorToHttpException(err, { generateContentCalls: 0 });
      }
      throw err;
    }
  }

  private buildBoundedHistory(history?: ChatHistoryTurn[]): ChatHistoryTurn[] {
    if (!Array.isArray(history) || history.length === 0) return [];
    const cleaned = history
      .filter(
        (item) =>
          item &&
          (item.role === "user" || item.role === "model") &&
          typeof item.text === "string" &&
          item.text.trim().length > 0,
      )
      .map((item) => ({
        role: item.role,
        text: item.text.trim().slice(0, 3000),
      }));

    // Keep only the most recent turns within AI_CHAT_MAX_HISTORY_TURNS and AI_CHAT_MAX_HISTORY_CHARS
    const selected: ChatHistoryTurn[] = [];
    let totalChars = 0;
    for (let i = cleaned.length - 1; i >= 0; i--) {
      if (selected.length >= AI_CHAT_MAX_HISTORY_TURNS) break;
      const item = cleaned[i]!;
      if (totalChars + item.text.length > AI_CHAT_MAX_HISTORY_CHARS) break;
      selected.unshift(item);
      totalChars += item.text.length;
    }

    // Ensure conversation history begins with a user turn if non-empty
    while (selected.length > 0 && selected[0]!.role !== "user") {
      selected.shift();
    }

    return selected;
  }

  async chat(input: {
    message: string;
    model?: string;
    mode?: "single" | "conversation";
    history?: ChatHistoryTurn[];
    topicId?: string;
    temperature?: number;
    maxOutputTokens?: number;
    includeDebug?: boolean;
  }): Promise<AiChatResult> {
    const startTime = Date.now();
    const cfg = loadConfig();
    const trimmedMessage = input.message.trim();

    if (!trimmedMessage) {
      throw new BadRequestException({
        ok: false,
        code: "EMPTY_MESSAGE",
        message: "Tin nhắn không được để trống.",
        generateContentCalls: 0,
      });
    }

    if (trimmedMessage.length > AI_CHAT_MAX_MESSAGE_CHARS) {
      throw new BadRequestException({
        ok: false,
        code: "MESSAGE_TOO_LONG",
        message: `Tin nhắn vượt quá giới hạn ${AI_CHAT_MAX_MESSAGE_CHARS} ký tự (hiện tại ${trimmedMessage.length} ký tự).`,
        generateContentCalls: 0,
      });
    }

    let finalUserText = trimmedMessage;
    if (input.topicId?.trim()) {
      const topic = await this.topicRepository.getTopicById(input.topicId.trim());
      const snippet = topic.prompt.slice(0, 60);
      if (!trimmedMessage.includes(snippet)) {
        finalUserText = `[Selected Writing Topic · ${topic.writingType}]\n${topic.prompt}\n\n${trimmedMessage}`;
      }
    }

    const mode: "single" | "conversation" =
      input.mode === "conversation" ? "conversation" : "single";
    const boundedHistory =
      mode === "conversation" ? this.buildBoundedHistory(input.history) : [];

    const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [
      ...boundedHistory.map((h) => ({
        role: h.role,
        parts: [{ text: h.text }],
      })),
      { role: "user", parts: [{ text: finalUserText }] },
    ];

    const temperature =
      typeof input.temperature === "number" && Number.isFinite(input.temperature)
        ? Math.min(2, Math.max(0, input.temperature))
        : cfg.aiTemperature;
    const maxOutputTokens =
      typeof input.maxOutputTokens === "number" && Number.isFinite(input.maxOutputTokens)
        ? Math.min(2048, Math.max(32, Math.round(input.maxOutputTokens)))
        : cfg.aiMaxOutputTokens;

    if (cfg.aiProviderMode === "mock") {
      const latencyMs = Date.now() - startTime;
      const mockReply = `[Mock AI Reply] Received ${trimmedMessage.length} chars (${mode} mode).`;
      const mockRequestBody: GeminiGenerateContentRequest = {
        systemInstruction: { parts: [{ text: AI_CHAT_SYSTEM_INSTRUCTION }] },
        contents,
        generationConfig: { temperature, maxOutputTokens },
      };
      return {
        ok: true,
        reply: mockReply,
        model: input.model && input.model !== "auto" ? input.model : "mock-gemini-flash-lite",
        mode,
        httpStatus: 200,
        latencyMs,
        providerCallMs: latencyMs,
        finishReason: "STOP",
        generateContentCalls: 1,
        historyTurnsSent: boundedHistory.length,
        usage: {
          promptTokenCount: Math.ceil(finalUserText.length / 4),
          candidatesTokenCount: Math.ceil(mockReply.length / 4),
          totalTokenCount: Math.ceil((finalUserText.length + mockReply.length) / 4),
          thoughtsTokenCount: 0,
          cachedContentTokenCount: 0,
        },
        ...(input.includeDebug
          ? {
              debug: {
                endpoint: "mock://v1beta/models/mock-gemini-flash-lite:generateContent",
                requestBody: mockRequestBody,
                responseBody: { finishReason: "STOP", replyPreview: mockReply },
              },
            }
          : {}),
      };
    }

    try {
      const res = await this.provider.generateContentText({
        systemInstruction: AI_CHAT_SYSTEM_INSTRUCTION,
        contents,
        model: input.model,
        temperature,
        maxOutputTokens,
      });

      this.telemetryService.recordAiSuccess({
        operation: "ai_chat",
        model: res.model,
        promptPrepMs: Math.max(0, res.latencyMs - res.providerCallMs),
        providerCallMs: res.providerCallMs,
        responseParseMs: 0,
        totalLatencyMs: res.latencyMs,
        promptTokenCount: res.usage.promptTokenCount,
        candidatesTokenCount: res.usage.candidatesTokenCount,
        totalTokenCount: res.usage.totalTokenCount,
        thoughtsTokenCount: res.usage.thoughtsTokenCount,
      });

      this.logger.log(
        `AI chat completed model=${res.model} mode=${mode} latency=${res.latencyMs}ms tokens=${res.usage.totalTokenCount}`,
      );

      return {
        ok: true,
        reply: res.text,
        model: res.model,
        mode,
        httpStatus: res.httpStatus,
        latencyMs: res.latencyMs,
        providerCallMs: res.providerCallMs,
        finishReason: res.finishReason,
        generateContentCalls: res.generateContentCalls,
        historyTurnsSent: boundedHistory.length,
        usage: res.usage,
        ...(input.includeDebug ? { debug: res.debug } : {}),
      };
    } catch (err) {
      const latencyMs = Date.now() - startTime;
      if (err instanceof ShopAiKeyError) {
        this.telemetryService.recordAiError({
          operation: "ai_chat",
          model: err.options?.model || input.model || "auto",
          errorCode: err.code,
          promptPrepMs: 0,
          providerCallMs: latencyMs,
          responseParseMs: 0,
          totalLatencyMs: latencyMs,
        });
        throw mapShopAiKeyErrorToHttpException(err, {
          latencyMs,
          generateContentCalls: err.dispatched ? 1 : 0,
        });
      }
      throw err;
    }
  }
}
