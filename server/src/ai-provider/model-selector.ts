import type { GeminiModelInfo, NormalizedAiModel } from "./shopaikey-gemini.types";

const PLACEHOLDER_KEY_PATTERNS = [
  /^your[-_]/i,
  /^sk-your-/i,
  /^changeme$/i,
  /^replace[-_]?me/i,
  /^example/i,
  /^test[-_]?key$/i,
  /^<.*>$/,
];

const NON_TEXT_OR_SPECIALIZED_PATTERNS = [
  /embedding/i,
  /\bembed\b/i,
  /imagen/i,
  /\bimage\b/i,
  /nano-banana/i,
  /\bveo\b/i,
  /\btts\b/i,
  /audio/i,
  /speech/i,
  /whisper/i,
  /suno/i,
  /rerank/i,
  /lyria/i,
  /music/i,
  /robotics/i,
  /computer-use/i,
  /\baqa\b/i,
  /bisect/i,
  /vision/i,
];

const DISALLOWED_AUTO_COST_PATTERNS = [
  /\bpro\b/i,
  /ultra/i,
  /preview/i,
  /\bexp\b/i,
  /experimental/i,
  /deep-research/i,
  /thinking/i,
];

export function isPlaceholderApiKey(rawKey: string | undefined | null): boolean {
  const key = (rawKey ?? "").trim();
  if (!key) return true;
  if (key.length < 8) return true;
  return PLACEHOLDER_KEY_PATTERNS.some((re) => re.test(key));
}

export function maskApiKey(rawKey: string | undefined | null): string {
  const key = (rawKey ?? "").trim();
  if (isPlaceholderApiKey(key)) return "Chưa cấu hình";
  if (key.length <= 8) return "****";
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

export function normalizeModelId(rawName: string): string {
  return rawName.trim().replace(/^models\//i, "");
}

function extractVersionScore(id: string): number {
  const match = id.match(/gemini-(\d+)(?:\.(\d+))?/i);
  if (!match) return 0;
  const major = Number.parseInt(match[1] ?? "0", 10);
  const minor = Number.parseInt(match[2] ?? "0", 10);
  return major * 100 + minor;
}

export function evaluateModelEligibility(model: GeminiModelInfo): NormalizedAiModel {
  const rawName = (model.name || "").trim();
  const id = normalizeModelId(rawName);
  const displayName = (model.displayName || id || rawName).trim();
  const methodsProvided = Array.isArray(model.supportedGenerationMethods);
  const methods = methodsProvided ? model.supportedGenerationMethods! : [];

  let eligibleForAuto = true;
  let autoPolicyReason = "Phù hợp chính sách tiết kiệm chi phí";
  let tierPriority = 0;

  const combined = `${id} ${displayName} ${model.description ?? ""}`;
  const isNonText = NON_TEXT_OR_SPECIALIZED_PATTERNS.some((re) => re.test(combined));

  // If proxy omits supportedGenerationMethods (null), infer support only for non-specialized text models
  const supportsGenerateContent = methodsProvided
    ? methods.includes("generateContent")
    : Boolean(id) && !isNonText && /gemini/i.test(id);

  if (!id) {
    eligibleForAuto = false;
    autoPolicyReason = "Thiếu tên model hợp lệ";
  } else if (isNonText) {
    eligibleForAuto = false;
    autoPolicyReason = "Model chuyên dụng (embedding/hình ảnh/âm thanh/video), không dùng cho chấm văn bản";
  } else if (!supportsGenerateContent) {
    eligibleForAuto = false;
    autoPolicyReason = "Không hỗ trợ phương thức generateContent";
  } else if (!/gemini/i.test(id)) {
    eligibleForAuto = false;
    autoPolicyReason = "Không phải dòng Gemini text ổn định";
  } else if (DISALLOWED_AUTO_COST_PATTERNS.some((re) => re.test(id))) {
    eligibleForAuto = false;
    autoPolicyReason = "Không chọn tự động model Pro, preview, experimental hoặc chi phí cao";
  } else {
    const isFlashLite = /flash-lite/i.test(id);
    const isFlash = /flash/i.test(id);

    if (!isFlashLite && !isFlash) {
      eligibleForAuto = false;
      autoPolicyReason = "Chỉ ưu tiên dòng Gemini Flash-Lite hoặc Flash ổn định";
    } else {
      const verScore = extractVersionScore(id);
      const isLatestAlias = /-latest$/i.test(id);
      // Prioritize Flash-Lite > Flash, newer stable major.minor > older, pinned > -latest alias
      tierPriority =
        (isFlashLite ? 20000 : 10000) + verScore * 10 + (isLatestAlias ? 0 : 5);
      autoPolicyReason = isFlashLite
        ? "Ưu tiên cao: Gemini Flash-Lite ổn định, tiết kiệm chi phí"
        : "Ưu tiên: Gemini Flash ổn định, phù hợp tác vụ văn bản";
    }
  }

  return {
    id,
    rawName: rawName || `models/${id}`,
    displayName,
    version: model.version ?? null,
    description: model.description ?? null,
    inputTokenLimit: typeof model.inputTokenLimit === "number" ? model.inputTokenLimit : null,
    outputTokenLimit: typeof model.outputTokenLimit === "number" ? model.outputTokenLimit : null,
    supportedGenerationMethods: methods,
    supportsGenerateContent,
    eligibleForAuto,
    autoPolicyReason,
    tierPriority,
  };
}

export function selectModelFromList(
  rawModels: GeminiModelInfo[],
  configuredModel: string,
): {
  models: NormalizedAiModel[];
  selectedModel: NormalizedAiModel | null;
  selectionMode: "auto" | "explicit";
  selectionReason: string;
} {
  const models = rawModels.map(evaluateModelEligibility);
  const target = configuredModel.trim() || "auto";

  if (target.toLowerCase() === "auto") {
    const eligible = models
      .filter((m) => m.eligibleForAuto)
      .sort((a, b) => b.tierPriority - a.tierPriority || a.id.localeCompare(b.id));

    if (eligible.length === 0) {
      return {
        models,
        selectedModel: null,
        selectionMode: "auto",
        selectionReason:
          "Không tìm thấy model Gemini Flash-Lite hoặc Flash ổn định hỗ trợ generateContent trong danh sách API. Vui lòng chọn model thủ công qua SHOPAIKEY_MODEL thay vì tự động dùng model đắt tiền.",
      };
    }

    const best = eligible[0]!;
    return {
      models,
      selectedModel: best,
      selectionMode: "auto",
      selectionReason: `Tự động chọn "${best.id}" (${best.autoPolicyReason})`,
    };
  }

  const normalizedTarget = normalizeModelId(target);
  const matched = models.find(
    (m) =>
      m.id.toLowerCase() === normalizedTarget.toLowerCase() ||
      m.rawName.toLowerCase() === target.toLowerCase(),
  );

  if (!matched) {
    return {
      models,
      selectedModel: null,
      selectionMode: "explicit",
      selectionReason: `Model "${normalizedTarget}" không có trong danh sách model khả dụng từ ShopAIKey.`,
    };
  }

  if (!matched.supportsGenerateContent) {
    return {
      models,
      selectedModel: null,
      selectionMode: "explicit",
      selectionReason: `Model "${matched.id}" không hỗ trợ generateContent.`,
    };
  }

  return {
    models,
    selectedModel: matched,
    selectionMode: "explicit",
    selectionReason: `Sử dụng model được chỉ định: "${matched.id}"`,
  };
}

export function supportsThinkingBudgetConfig(modelId: string): boolean {
  // Gemini 2.5 and 3.x Flash / Flash-Lite models support thinkingConfig.thinkingBudget; older 1.5/2.0 models reject it with 400.
  return /gemini-(?:2\.5|3(?:\.\d+)?)-flash/i.test(modelId);
}

export type ModelTaskMode = "quick" | "deep" | "test";

/**
 * Luồng 03 Model Router:
 * - Quick / Test tasks strictly use stable Flash-Lite / Flash (or configured non-auto model).
 * - Deep tasks only use a stronger model when explicitly requested & configured; never auto-escalates on failure.
 */
export function routeModelForTask(params: {
  rawModels: GeminiModelInfo[];
  configuredModel: string;
  taskMode: ModelTaskMode;
  requestedModel?: string;
  deepModel?: string;
}) {
  const requested = params.requestedModel?.trim();
  if (requested && requested.toLowerCase() !== "auto") {
    return selectModelFromList(params.rawModels, requested);
  }

  if (params.taskMode === "deep" && params.deepModel?.trim() && params.deepModel.trim().toLowerCase() !== "auto") {
    return selectModelFromList(params.rawModels, params.deepModel.trim());
  }

  return selectModelFromList(params.rawModels, params.configuredModel);
}
