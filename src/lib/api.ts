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

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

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
  sourceId: string;
  synthetic: boolean;
  sampleCount?: number;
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
