import { z } from "zod";

const criterionSchema = z.object({ band: z.number(), comment: z.string() });

export const ERROR_CATEGORIES = ["grammar", "vocabulary", "structure", "coherence"] as const;
export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];

export const ERROR_LABEL: Record<ErrorCategory, string> = {
  grammar: "Ngữ pháp",
  vocabulary: "Từ vựng",
  structure: "Cấu trúc câu",
  coherence: "Mạch lạc",
};

export const feedbackSchema = z.object({
  task_response: criterionSchema,
  coherence: criterionSchema,
  lexical: criterionSchema,
  grammar: criterionSchema,
  summary: z.string(),
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
  errors: z.array(
    z.object({
      category: z.enum(ERROR_CATEGORIES),
      original: z.string(),
      correction: z.string(),
      explanation: z.string(),
    }),
  ),
  vocabulary_upgrades: z.array(
    z.object({ original: z.string(), suggestion: z.string(), note: z.string() }),
  ),
  improved_version: z.string(),
});

export type Feedback = z.infer<typeof feedbackSchema>;

export function parseFeedback(value: unknown): Feedback | null {
  const r = feedbackSchema.safeParse(value);
  return r.success ? r.data : null;
}

export type Scores = {
  overall: number;
  task: number;
  coherence: number;
  lexical: number;
  grammar: number;
};
