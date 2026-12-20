// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { buildStage1GradePrompt } from "../ai-provider/prompt-builder";

it("keeps the diagnostic essay, question and rubric together without leaking reference labels", () => {
  const rows = readFileSync("datasetwrting/offline-evaluation/synthetic_diagnostic.jsonl", "utf8")
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  const flags = new Set<string>();
  for (const row of rows) {
    row.flags.forEach((flag: string) => flags.add(flag));
    const { userPrompt, systemInstruction } = buildStage1GradePrompt({
      topicId: row.topicId,
      title: "Practice",
      prompt: row.question,
      writingType: "IELTS Task 2",
      levelLabel: "IELTS",
      minWords: 250,
      essay: row.essay,
      wordCount: row.wordCount,
    });
    expect(userPrompt).toContain(row.question);
    expect(userPrompt).toContain("<ESSAY>\n" + row.essay + "\n</ESSAY>");
    expect(userPrompt).not.toContain(JSON.stringify(row.scores));
    expect(systemInstruction).toContain("Rubric:");
  }
  for (const flag of ["off_topic", "underlength", "language_errors", "weak_development"])
    expect(flags.has(flag)).toBe(true);
});
