// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  inferPromptDifficulty,
  mapErrorCategoryToGroup,
  sanitizeDatasetText,
  streamJsonArrayObjects,
} from "../dataset/dataset-importer.lib";

describe("Dataset Streaming Parser & Normalizer", () => {
  it("sanitizes control chars and redacts email PII", () => {
    const raw = "Hello\u0007 world contact test.user@example.com for info ";
    expect(sanitizeDatasetText(raw)).toBe("Hello world contact [redacted-email] for info");
  });

  it("maps error categories to G/V/C/T groups and infers prompt CEFR", () => {
    expect(mapErrorCategoryToGroup("Collocation")).toBe("V");
    expect(mapErrorCategoryToGroup("Sentences, questions and connectors")).toBe("C");
    expect(mapErrorCategoryToGroup("subject_verb_agreement")).toBe("G");

    expect(
      inferPromptDifficulty({ task: 1, exam_module: "general", question_type: "letter" }).cefrLevel,
    ).toBe("B1");
    expect(
      inferPromptDifficulty({ task: 2, exam_module: "academic_or_general", source_id: "synessay" })
        .cefrLevel,
    ).toBe("C1");
  });

  it("streams real dataset files without loading everything into a single JSON.parse array", async () => {
    const datasetRoot = "C:\\Users\\ACER\\Downloads\\ielts-writing-dataset";
    if (!fs.existsSync(datasetRoot)) return; // Skip cleanly on CI without local Downloads folder

    const t1Path = path.join(datasetRoot, "data/ielts/writing_task_1.json");
    let countT1 = 0;
    for await (const obj of streamJsonArrayObjects(t1Path)) {
      expect(obj["id"]).toBeTruthy();
      countT1++;
    }
    expect(countT1).toBe(26);

    const errPath = path.join(datasetRoot, "data/grammar/error_correction.json");
    let countErr = 0;
    for await (const obj of streamJsonArrayObjects(errPath)) {
      expect(obj["incorrect"]).toBeTruthy();
      countErr++;
    }
    expect(countErr).toBe(3005);
  });
});
