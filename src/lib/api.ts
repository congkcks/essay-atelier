import { mark, tracedFetch } from "./auth-trace";
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly data?: unknown,
  ) {
    super(message);
  }
}

let refreshInFlight: Promise<boolean> | null = null;

// /me can rotate the refresh cookie too. Serialize it with explicit refreshes.
let profileInFlight: Promise<{ user: UserProfile | null }> | null = null;
export function loadSessionProfile() {
  if (profileInFlight) return profileInFlight;
  const pendingRefresh = refreshInFlight;
  profileInFlight = (async () => {
    if (pendingRefresh) await pendingRefresh;
    return apiFetch<{ user: UserProfile | null }>("/api/auth/me");
  })().finally(() => {
    profileInFlight = null;
  });
  return profileInFlight;
}

async function tryRefreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  if (profileInFlight)
    return profileInFlight.then(
      (profile) => Boolean(profile.user),
      () => false,
    );
  refreshInFlight = (async () => {
    try {
      const res = await tracedFetch("/api/auth/refresh", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function apiFetch<T>(path: string, init?: RequestInit, _retried = false): Promise<T> {
  const res = await tracedFetch(path, {
    credentials: "include",
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (
    res.status === 401 &&
    !_retried &&
    !path.startsWith("/api/auth/login") &&
    !path.startsWith("/api/auth/register") &&
    !path.startsWith("/api/auth/refresh") &&
    !path.startsWith("/api/auth/me")
  ) {
    mark("interceptor.refresh");
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiFetch<T>(path, init, true);
    }
  }

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }

  if (!res.ok) {
    const obj = (parsed && typeof parsed === "object" ? parsed : {}) as {
      message?: string | string[];
      code?: string;
    };
    const msg = Array.isArray(obj.message)
      ? obj.message.join(", ")
      : obj.message || `Lỗi hệ thống (${res.status})`;
    throw new ApiError(res.status, msg, obj.code, parsed);
  }

  return parsed as T;
}

export async function apiStreamPost(
  path: string,
  body: unknown,
  onEvent: (event: string, data: Record<string, unknown>) => void,
  signal?: AbortSignal,
  _retried = false,
): Promise<void> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "include",
    signal,
    headers: {
      "content-type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(body),
  });

  if (res.status === 401 && !_retried) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiStreamPost(path, body, onEvent, signal, true);
    }
  }

  if (!res.ok) {
    const text = await res.text();
    let obj: { message?: string | string[]; code?: string } = {};
    if (text) {
      try {
        obj = JSON.parse(text) as { message?: string | string[]; code?: string };
      } catch {
        obj = { message: text };
      }
    }
    const msg = Array.isArray(obj.message)
      ? obj.message.join(", ")
      : obj.message || `Lỗi hệ thống (${res.status})`;
    throw new ApiError(res.status, msg, obj.code, obj);
  }

  if (!res.body) {
    throw new ApiError(500, "Trình duyệt không hỗ trợ đọc luồng phản hồi (streaming).");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let currentEvent = "message";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (!line) {
        currentEvent = "message";
        continue;
      }
      if (line.startsWith("event:")) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        const rawJson = line.slice(5).trim();
        if (!rawJson) continue;
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(rawJson) as Record<string, unknown>;
        } catch {
          continue;
        }
        onEvent(currentEvent, parsed);
      }
    }
  }
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  role: "user" | "admin";
  cefrLevel: string;
  targetBand: number;
  dailyWordGoal: number;
  dailyAiQuota: number;
  createdAt: string;
}

export interface TaskFigureData {
  kind: "line" | "bar" | "table" | "pie" | "process" | string;
  unit?: string;
  labels?: string[];
  series?: Array<{ name: string; values: number[] }>;
  steps?: string[];
  image_path?: string;
  description?: string;
}

export interface WritingPromptItem {
  id: string;
  title?: string;
  exam?: "IELTS" | "GENERAL_ENGLISH";
  task: number;
  examModule: string;
  topic: string;
  questionType: string;
  cefrLevel: string;
  difficulty: string;
  prompt: string;
  minWords: number;
  timeLimitMinutes: number;
  figure?: TaskFigureData | null;
  bulletPoints?: string[] | null;
  register?: string | null;
  hintVi?: string | null;
  guidance?: string | null;
  sourceId: string;
  sourceName?: string;
  sourceType?: "verified_exam" | "synthetic_practice" | "original_practice";
  verifiedYear?: number | null;
  license?: string;
  tags?: string[];
  synthetic: boolean;
  sampleCount?: number;
  isBookmarked?: boolean;
  userProgress?: {
    completedCount: number;
    bestBand: number | null;
    hasDraft: boolean;
    draftWords: number;
  } | null;
}

export interface LocalIssue {
  id: string;
  code: "G" | "V" | "C" | "T";
  category: string;
  ruleId: string;
  original: string;
  correction: string;
  explanationVi: string;
  start: number;
  end: number;
  source: "rule" | "dataset";
}

export interface LocalAnalysisResult {
  wordCount: number;
  sentenceCount: number;
  paragraphCount: number;
  avgSentenceLength: number;
  lexicalDiversity: number;
  repeatedWords: Array<{ word: string; count: number }>;
  issues: LocalIssue[];
}

export interface VerifiedErrorItem {
  id: string;
  code: "G" | "V" | "C" | "T";
  category: "grammar" | "vocabulary" | "coherence" | "structure";
  original: string;
  correction: string;
  note: string;
  start: number | null;
  end: number | null;
  verifiedInText: boolean;
}

export interface AiFeedbackPayload {
  mode: "fast" | "deep";
  summary: string;
  comments: { tr: string; cc: string; lr: string; gra: string };
  errors: VerifiedErrorItem[];
  tips: string[];
  strengths?: string[];
  vocabulary_upgrades?: Array<{ original: string; suggestion: string; note: string }>;
  paragraph_notes?: string[];
}

export interface SubmissionRecord {
  id: string;
  promptId: string;
  parentSubmissionId?: string | null;
  versionNumber: number;
  content: string;
  wordCount: number;
  durationSeconds: number;
  gradingMode: "local" | "fast" | "deep";
  status: "pending" | "processing" | "completed" | "failed" | "uncertain";
  overallBand: number | null;
  taskScore: number | null;
  coherenceScore: number | null;
  lexicalScore: number | null;
  grammarScore: number | null;
  localAnalysis: LocalAnalysisResult;
  aiFeedback: AiFeedbackPayload | null;
  cacheHit: boolean;
  modelUsed: string | null;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  createdAt: string;
  gradedAt: string | null;
}

export const ERROR_CODE_META: Record<
  "G" | "V" | "C" | "T",
  { label: string; badgeClass: string; markClass: string }
> = {
  G: {
    label: "Ngữ pháp (G)",
    badgeClass: "bg-red-100 text-red-900 border-red-200 dark:bg-red-950/50 dark:text-red-200",
    markClass: "bg-red-100/90 border-b-2 border-red-500 text-foreground dark:bg-red-950/60",
  },
  V: {
    label: "Từ vựng (V)",
    badgeClass:
      "bg-amber-100 text-amber-950 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200",
    markClass: "bg-amber-100/90 border-b-2 border-amber-500 text-foreground dark:bg-amber-950/60",
  },
  C: {
    label: "Mạch lạc (C)",
    badgeClass: "bg-sky-100 text-sky-900 border-sky-200 dark:bg-sky-950/50 dark:text-sky-200",
    markClass: "bg-sky-100/90 border-b-2 border-sky-500 text-foreground dark:bg-sky-950/60",
  },
  T: {
    label: "Cấu trúc & Đề bài (T)",
    badgeClass:
      "bg-violet-100 text-violet-900 border-violet-200 dark:bg-violet-950/50 dark:text-violet-200",
    markClass:
      "bg-violet-100/90 border-b-2 border-violet-500 text-foreground dark:bg-violet-950/60",
  },
};
