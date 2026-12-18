export type ShopAiKeyErrorCode =
  | "MISSING_API_KEY"
  | "AUTH_ERROR"
  | "PAYMENT_REQUIRED"
  | "RATE_LIMIT"
  | "PROVIDER_ERROR"
  | "TIMEOUT"
  | "NETWORK_ERROR"
  | "NO_ELIGIBLE_MODEL"
  | "MODEL_NOT_FOUND"
  | "MODEL_UNSUPPORTED"
  | "BAD_REQUEST"
  | "SAFETY_BLOCKED"
  | "MAX_TOKENS_TRUNCATED"
  | "EMPTY_RESPONSE"
  | "STREAM_INTERRUPTED"
  | "INVALID_JSON"
  | "INVALID_SCHEMA"
  | "CIRCUIT_OPEN";

export type StreamFailurePhase = "pre_request" | "stream_connect" | "mid_stream";

export class ShopAiKeyError extends Error {
  constructor(
    public readonly code: ShopAiKeyErrorCode,
    message: string,
    public readonly options?: {
      httpStatus?: number;
      dispatched?: boolean;
      retryable?: boolean;
      model?: string;
      finishReason?: string;
      detail?: string;
      retryAfterSeconds?: number;
      streamPhase?: StreamFailurePhase;
      tokensReceived?: boolean;
      partialUsage?: NormalizedUsageMetadata;
    },
  ) {
    super(message);
    this.name = "ShopAiKeyError";
  }

  get httpStatus(): number | undefined {
    return this.options?.httpStatus;
  }

  get dispatched(): boolean {
    return Boolean(this.options?.dispatched);
  }

  get streamPhase(): StreamFailurePhase | undefined {
    return this.options?.streamPhase;
  }

  get tokensReceived(): boolean {
    return Boolean(this.options?.tokensReceived);
  }

  get partialUsage(): NormalizedUsageMetadata | undefined {
    return this.options?.partialUsage;
  }

  get retryAfterSeconds(): number | undefined {
    return this.options?.retryAfterSeconds;
  }
}

export interface GeminiModelInfo {
  name: string;
  baseModelId?: string;
  version?: string;
  displayName?: string;
  description?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  supportedGenerationMethods?: string[];
  temperature?: number;
  maxTemperature?: number;
  topP?: number;
  topK?: number;
}

export interface GeminiModelsListResponse {
  models?: GeminiModelInfo[];
  nextPageToken?: string;
}

export interface NormalizedAiModel {
  id: string;
  rawName: string;
  displayName: string;
  version: string | null;
  description: string | null;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
  supportedGenerationMethods: string[];
  supportsGenerateContent: boolean;
  eligibleForAuto: boolean;
  autoPolicyReason: string;
  tierPriority: number;
}

export interface GeminiContentPart {
  text?: string;
  thought?: boolean;
}

export interface GeminiGenerateContentRequest {
  systemInstruction?: {
    parts: Array<{ text: string }>;
  };
  contents: Array<{
    role?: "user" | "model";
    parts: Array<{ text: string }>;
  }>;
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
    topP?: number;
    topK?: number;
    responseMimeType?: string;
    responseSchema?: Record<string, unknown>;
    thinkingConfig?: {
      thinkingBudget?: number;
    };
  };
}

export interface GeminiUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
  [key: string]: unknown;
}

export interface GeminiCandidate {
  content?: {
    role?: string;
    parts?: GeminiContentPart[];
  };
  finishReason?: string;
  safetyRatings?: Array<Record<string, unknown>>;
}

export interface GeminiGenerateContentResponse {
  candidates?: GeminiCandidate[];
  usageMetadata?: GeminiUsageMetadata;
  promptFeedback?: {
    blockReason?: string;
    safetyRatings?: Array<Record<string, unknown>>;
  };
  modelVersion?: string;
}

export interface NormalizedUsageMetadata {
  promptTokenCount: number;
  candidatesTokenCount: number;
  totalTokenCount: number;
  thoughtsTokenCount: number;
  cachedContentTokenCount: number;
  extra?: Record<string, unknown>;
}

export interface GeminiCompletionResult<T> {
  data: T;
  rawText: string;
  model: string;
  httpStatus: number;
  latencyMs: number;
  ttftMs?: number;
  providerCallMs: number;
  responseParseMs: number;
  finishReason: string;
  usage: NormalizedUsageMetadata;
  compatibilityFallbackUsed: boolean;
}

export interface GeminiChatCompletionResult {
  text: string;
  model: string;
  httpStatus: number;
  latencyMs: number;
  providerCallMs: number;
  finishReason: string;
  generateContentCalls: number;
  usage: NormalizedUsageMetadata;
  debug: {
    endpoint: string;
    requestBody: GeminiGenerateContentRequest;
    responseBody: {
      modelVersion?: string;
      finishReason: string;
      usageMetadata?: GeminiUsageMetadata;
      candidatesCount: number;
      replyPreview: string;
    };
  };
}

export interface ModelListResult {
  models: NormalizedAiModel[];
  selectedModel: NormalizedAiModel | null;
  selectionMode: "auto" | "explicit";
  selectionReason: string;
  fromCache: boolean;
  fetchedAt: string;
  httpStatus?: number;
  latencyMs?: number;
}
