import { z } from "zod";
import {
  ShopAiKeyError,
  type GeminiGenerateContentResponse,
  type NormalizedUsageMetadata,
} from "./shopaikey-gemini.types";

const BLOCKED_FINISH_REASONS = new Set([
  "SAFETY",
  "RECITATION",
  "LANGUAGE",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
]);

export function normalizeUsageMetadata(
  raw: GeminiGenerateContentResponse["usageMetadata"],
): NormalizedUsageMetadata {
  const promptTokenCount =
    typeof raw?.promptTokenCount === "number" ? raw.promptTokenCount : 0;
  const candidatesTokenCount =
    typeof raw?.candidatesTokenCount === "number" ? raw.candidatesTokenCount : 0;
  const thoughtsTokenCount =
    typeof raw?.thoughtsTokenCount === "number" ? raw.thoughtsTokenCount : 0;
  const cachedContentTokenCount =
    typeof raw?.cachedContentTokenCount === "number" ? raw.cachedContentTokenCount : 0;
  const totalTokenCount =
    typeof raw?.totalTokenCount === "number"
      ? raw.totalTokenCount
      : promptTokenCount + candidatesTokenCount + thoughtsTokenCount;

  const knownKeys = new Set([
    "promptTokenCount",
    "candidatesTokenCount",
    "totalTokenCount",
    "thoughtsTokenCount",
    "cachedContentTokenCount",
  ]);
  const extra: Record<string, unknown> = {};
  if (raw && typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) {
      if (!knownKeys.has(k) && v !== undefined) {
        extra[k] = v;
      }
    }
  }

  return {
    promptTokenCount,
    candidatesTokenCount,
    totalTokenCount,
    thoughtsTokenCount,
    cachedContentTokenCount,
    ...(Object.keys(extra).length > 0 ? { extra } : {}),
  };
}

function checkFinishReason(finishReason: string, model: string, allowPartialOnMaxTokens: boolean) {
  if (BLOCKED_FINISH_REASONS.has(finishReason)) {
    throw new ShopAiKeyError(
      "SAFETY_BLOCKED",
      `Phản hồi AI bị chặn bởi chính sách an toàn (${finishReason}).`,
      { dispatched: true, model, finishReason },
    );
  }

  if (finishReason === "MAX_TOKENS" && !allowPartialOnMaxTokens) {
    throw new ShopAiKeyError(
      "MAX_TOKENS_TRUNCATED",
      "Phản hồi AI bị cắt ngắn do chạm giới hạn maxOutputTokens.",
      { dispatched: true, model, finishReason },
    );
  }
}

function extractCandidateParts(
  payload: GeminiGenerateContentResponse,
  model: string,
  allowPartialOnMaxTokens: boolean,
): { text: string; finishReason: string } {
  if (payload.promptFeedback?.blockReason) {
    throw new ShopAiKeyError(
      "SAFETY_BLOCKED",
      `Yêu cầu bị chặn bởi bộ lọc an toàn của provider (${payload.promptFeedback.blockReason}).`,
      {
        dispatched: true,
        model,
        finishReason: payload.promptFeedback.blockReason,
      },
    );
  }

  if (!Array.isArray(payload.candidates) || payload.candidates.length === 0) {
    throw new ShopAiKeyError(
      "EMPTY_RESPONSE",
      "Provider không trả về candidate nào trong response.",
      { dispatched: true, model },
    );
  }

  const candidate = payload.candidates[0]!;
  const finishReason = candidate.finishReason ?? "UNKNOWN";

  checkFinishReason(finishReason, model, allowPartialOnMaxTokens);

  const parts = candidate.content?.parts ?? [];
  // Exclude thinking parts (part.thought === true) so reasoning tokens never pollute output
  const textParts = parts
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text as string);

  const combined = textParts.join("").trim();
  if (!combined) {
    if (finishReason === "MAX_TOKENS") {
      throw new ShopAiKeyError(
        "MAX_TOKENS_TRUNCATED",
        "Phản hồi AI bị cắt ngắn do chạm giới hạn maxOutputTokens trước khi sinh nội dung.",
        { dispatched: true, model, finishReason },
      );
    }
    throw new ShopAiKeyError(
      "EMPTY_RESPONSE",
      "Response của Gemini không chứa nội dung văn bản hợp lệ.",
      { dispatched: true, model, finishReason },
    );
  }

  return { text: combined, finishReason };
}

export function extractTextFromGeminiResponse(
  payload: GeminiGenerateContentResponse,
  model: string,
): { text: string; finishReason: string } {
  return extractCandidateParts(payload, model, false);
}

export function extractChatTextFromGeminiResponse(
  payload: GeminiGenerateContentResponse,
  model: string,
): { text: string; finishReason: string } {
  return extractCandidateParts(payload, model, true);
}

// Repair only formatting. Never invent missing fields, closing brackets or scores.
function normalizeJsonFormatting(text: string): string {
  let result = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted && ch === "\\" && i + 1 < text.length) {
      result += ch + text[++i];
      continue;
    }
    if (ch === '"') quoted = !quoted;
    if (quoted && ch.charCodeAt(0) < 32) {
      result += JSON.stringify(ch).slice(1, -1);
      continue;
    }
    if (!quoted && ch === ",") {
      let next = i + 1;
      while (next < text.length && /\s/.test(text[next]!)) next++;
      if (text[next] === "}" || text[next] === "]") continue;
    }
    result += ch;
  }
  return result;
}

export function repairJsonString(rawText: string): string {
  let text = rawText.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  // Some gateways wrap the JSON object in a second JSON string.
  if (text.startsWith('"')) {
    try {
      const inner: unknown = JSON.parse(text);
      if (typeof inner !== "string" || !inner.trimStart().startsWith("{")) return text;
      text = inner.trim();
    } catch {
      return text;
    }
  }
  if (text.startsWith("[") || text.startsWith("{")) {
    try {
      JSON.parse(text);
      return text;
    } catch {
      if (text.startsWith("[")) return normalizeJsonFormatting(text);
    }
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return text;
  return normalizeJsonFormatting(text.slice(start, end + 1));
}

export function parseAndValidateGeminiJson<T>(
  rawText: string,
  schema: z.ZodType<T>,
  model: string,
  finishReason: string,
): T {
  checkFinishReason(finishReason, model, false);
  const candidateJson = repairJsonString(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidateJson);
  } catch {
    throw new ShopAiKeyError(
      "INVALID_JSON",
      "AI trả về văn bản không phải JSON hợp lệ.",
      {
        dispatched: true,
        model,
        finishReason,
        detail: "invalid_json_length=" + rawText.length,
      },
    );
  }

  const validated = schema.safeParse(parsed);
  if (!validated.success) {
    const issueSummary = validated.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
      .join("; ");
    throw new ShopAiKeyError(
      "INVALID_SCHEMA",
      `JSON từ AI không đúng cấu trúc schema yêu cầu (${issueSummary}).`,
      {
        dispatched: true,
        model,
        finishReason,
        detail: issueSummary,
      },
    );
  }

  return validated.data;
}
