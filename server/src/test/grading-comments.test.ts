// @vitest-environment node
import { expect, it } from "vitest";
import { parseAndValidateGeminiJson } from "../ai-provider/gemini-response-parser";
import {
  aiDeepGradeSchema,
  aiFastGradeSchema,
  STAGE1_GRADE_SCHEMA,
} from "../ai-provider/prompt-builder";

const grade = {
  scores: { tr: 6, cc: 6.5, lr: 7, gra: 6 },
  comments: { tr: "Đúng đề.", cc: 7, lr: "Từ vựng tốt.", gra: "Cần sửa thì." },
  summary: "Bài viết rõ ý.",
  errors: [],
  tips: [],
  strengths: [],
  vocabulary_upgrades: [],
};

it("recovers formatting without rewriting quoted feedback or changing scores", () => {
  const summary = 'Dấu ,] và ,} trong "trích dẫn"\nDòng hai\tgiữ nguyên.';
  const json = JSON.stringify({ ...grade, summary });
  const wrapped = "Kết quả\n" + json.slice(0, -1).replace("\\n", "\n").replace("\\t", "\t") + ",}";
  for (const text of [wrapped, JSON.stringify(json)]) {
    const result = parseAndValidateGeminiJson(text, STAGE1_GRADE_SCHEMA, "mock", "STOP");
    expect(result.summary).toBe(summary);
    expect(result.scores).toEqual(grade.scores);
  }
});

it("rejects ambiguous, incomplete, blocked or truncated grading responses", () => {
  const json = JSON.stringify(grade);
  for (const text of [json + json, json.slice(0, -1), "not json", '{"scores":{}}']) {
    expect(() => parseAndValidateGeminiJson(text, STAGE1_GRADE_SCHEMA, "mock", "STOP")).toThrow();
  }
  for (const reason of ["SAFETY", "MAX_TOKENS"]) {
    expect(() => parseAndValidateGeminiJson(json, STAGE1_GRADE_SCHEMA, "mock", reason)).toThrow();
  }
});

for (const [mode, schema] of Object.entries({
  test: STAGE1_GRADE_SCHEMA,
  fast: aiFastGradeSchema,
  deep: aiDeepGradeSchema,
})) {
  it(`${mode} keeps the actual band and other feedback when comments.cc is numeric`, () => {
    const result = parseAndValidateGeminiJson(JSON.stringify(grade), schema, "mock", "STOP");
    expect(result.scores).toEqual(grade.scores);
    expect(result.comments).toEqual({
      ...grade.comments,
      cc: "AI chưa cung cấp nhận xét bằng lời cho tiêu chí này.",
    });
  });

  it(`${mode} still rejects invalid scores and malformed comments`, () => {
    for (const cc of [null, {}, [], false, 15]) {
      expect(schema.safeParse({ ...grade, comments: { ...grade.comments, cc } }).success).toBe(false);
    }
    for (const cc of [10, "6.5", null]) {
      expect(schema.safeParse({ ...grade, scores: { ...grade.scores, cc } }).success).toBe(false);
    }
  });
}
