export type TaskType = "task1" | "task2" | "academic";

/** Counts English words the way IELTS examiners do: hyphenated words and contractions count once. */
export function countWords(text: string): number {
  const matches = text.trim().match(/[A-Za-zÀ-ỹ0-9]+(?:['’-][A-Za-zÀ-ỹ0-9]+)*/g);
  return matches ? matches.length : 0;
}

/** Snaps any number to a valid IELTS criterion band: 0–9 in half-band steps. */
export function clampBand(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(9, Math.max(0, Math.round(value * 2) / 2));
}

/**
 * Overall band from the four criteria, using the official IELTS rounding:
 * an average ending in .25 rounds up to .5, one ending in .75 rounds up to the next whole band.
 */
export function overallBand(scores: number[]): number {
  if (scores.length === 0) return 0;
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const whole = Math.floor(avg);
  const frac = avg - whole;
  let result: number;
  if (frac < 0.25) result = whole;
  else if (frac < 0.75) result = whole + 0.5;
  else result = whole + 1;
  return Math.min(9, result);
}

export function formatClock(totalSeconds: number): string {
  const sign = totalSeconds < 0 ? "−" : "";
  const s = Math.abs(totalSeconds);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${sign}${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export function formatBand(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return Number(n).toFixed(1);
}

export const TASK_LABEL: Record<TaskType, string> = {
  task1: "Task 1",
  task2: "Task 2",
  academic: "Academic",
};

export function firstCriterionName(task: TaskType): string {
  return task === "task1" ? "Task Achievement" : "Task Response";
}
