import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import postgres, { type Sql } from "postgres";
import { loadConfig } from "../config/env";
import {
  inferPromptDifficulty,
  mapErrorCategoryToGroup,
  normalizeLookupText,
  resolveDatasetDir,
  sanitizeDatasetText,
  streamJsonArrayObjects,
} from "../dataset/dataset-importer.lib";

interface ManifestFile {
  path: string;
  type: string;
  records: number;
  optional_reference?: boolean;
}

interface Manifest {
  dataset_version: string;
  files: ManifestFile[];
}

const BATCH_SIZE = 200;

async function upsertBatch(
  sql: Sql,
  recordType: string,
  batch: Record<string, unknown>[],
  seenKeys: Set<string>,
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];

  if (recordType === "writing_prompt") {
    const rows: Record<string, unknown>[] = [];
    for (const r of batch) {
      const id = sanitizeDatasetText(r["id"]);
      const prompt = sanitizeDatasetText(r["prompt"]);
      if (!id || !prompt || seenKeys.has(id)) {
        skipped++;
        continue;
      }
      seenKeys.add(id);
      const { cefrLevel, difficulty } = inferPromptDifficulty(r);
      const fig =
        r["figure"] && typeof r["figure"] === "object"
          ? { ...(r["figure"] as Record<string, unknown>) }
          : null;
      if (fig && typeof fig["image_path"] === "string") {
        // Rewrite to served static path under /dataset-assets/
        const fileName = path.basename(fig["image_path"]);
        fig["image_path"] = `/dataset-assets/task1/${fileName}`;
      }
      rows.push({
        id,
        task: Number(r["task"] ?? 2),
        exam_module: sanitizeDatasetText(r["exam_module"]) || "academic_or_general",
        topic: sanitizeDatasetText(r["topic"]) || "General",
        question_type: sanitizeDatasetText(r["question_type"]) || "opinion",
        cefr_level: cefrLevel,
        difficulty,
        prompt,
        min_words: Number(r["min_words"] ?? 250),
        time_limit_minutes: Number(r["time_limit_minutes"] ?? 40),
        figure: fig ? JSON.stringify(fig) : null,
        bullet_points: Array.isArray(r["bullet_points"])
          ? JSON.stringify(r["bullet_points"])
          : null,
        register: typeof r["register"] === "string" ? sanitizeDatasetText(r["register"]) : null,
        hint_vi: typeof r["hint_vi"] === "string" ? sanitizeDatasetText(r["hint_vi"]) : null,
        source_id: sanitizeDatasetText(r["source_id"]) || "original",
        license: sanitizeDatasetText(r["license"]) || "original-project-content",
        synthetic: Boolean(r["synthetic"] ?? true),
      });
    }
    if (rows.length > 0) {
      await sql`
        INSERT INTO public.writing_prompts ${sql(
          rows as never,
          "id",
          "task",
          "exam_module",
          "topic",
          "question_type",
          "cefr_level",
          "difficulty",
          "prompt",
          "min_words",
          "time_limit_minutes",
          "figure",
          "bullet_points",
          "register",
          "hint_vi",
          "source_id",
          "license",
          "synthetic",
        )}
        ON CONFLICT (id) DO UPDATE SET
          topic = EXCLUDED.topic,
          prompt = EXCLUDED.prompt,
          figure = EXCLUDED.figure,
          bullet_points = EXCLUDED.bullet_points,
          hint_vi = EXCLUDED.hint_vi,
          cefr_level = EXCLUDED.cefr_level,
          difficulty = EXCLUDED.difficulty
      `;
      imported += rows.length;
    }
  } else if (recordType === "essay") {
    const rows: Record<string, unknown>[] = [];
    for (const r of batch) {
      const id = sanitizeDatasetText(r["id"]);
      const promptId = sanitizeDatasetText(r["prompt_id"]);
      const essay = sanitizeDatasetText(r["essay"]);
      if (!id || !promptId || !essay || seenKeys.has(id)) {
        skipped++;
        continue;
      }
      seenKeys.add(id);
      const scores = (r["criterion_scores"] ?? {}) as Record<string, unknown>;
      rows.push({
        id,
        prompt_id: promptId,
        essay,
        word_count: Number(r["word_count"] ?? essay.split(/\s+/).length),
        tr_score: scores["TR"] != null ? Number(scores["TR"]) : null,
        cc_score: scores["CC"] != null ? Number(scores["CC"]) : null,
        lr_score: scores["LR"] != null ? Number(scores["LR"]) : null,
        gra_score: scores["GRA"] != null ? Number(scores["GRA"]) : null,
        criterion_mean: r["criterion_mean"] != null ? Number(r["criterion_mean"]) : null,
        reference_candidate: Boolean(r["reference_candidate"]),
        score_origin: sanitizeDatasetText(r["score_origin"]) || "llm_judgment",
        human_verified: Boolean(r["human_verified"]),
        split: typeof r["split"] === "string" ? sanitizeDatasetText(r["split"]) : null,
        flags: JSON.stringify(Array.isArray(r["flags"]) ? r["flags"] : []),
        source_id: sanitizeDatasetText(r["source_id"]) || "synessay",
        license: sanitizeDatasetText(r["license"]) || "CC-BY-4.0",
      });
    }
    if (rows.length > 0) {
      await sql`
        INSERT INTO public.sample_essays ${sql(
          rows as never,
          "id",
          "prompt_id",
          "essay",
          "word_count",
          "tr_score",
          "cc_score",
          "lr_score",
          "gra_score",
          "criterion_mean",
          "reference_candidate",
          "score_origin",
          "human_verified",
          "split",
          "flags",
          "source_id",
          "license",
        )}
        ON CONFLICT (id) DO UPDATE SET
          essay = EXCLUDED.essay,
          reference_candidate = EXCLUDED.reference_candidate,
          criterion_mean = EXCLUDED.criterion_mean
      `;
      imported += rows.length;
    }
  } else if (recordType === "error_correction") {
    const rows: Record<string, unknown>[] = [];
    for (const r of batch) {
      const id = sanitizeDatasetText(r["id"]);
      const incorrect = sanitizeDatasetText(r["incorrect"]);
      const correct = sanitizeDatasetText(r["correct"]);
      const category = sanitizeDatasetText(r["category"]) || "grammar";
      if (!id || !incorrect || !correct || seenKeys.has(id)) {
        skipped++;
        continue;
      }
      seenKeys.add(id);
      rows.push({
        id,
        incorrect,
        correct,
        normalized_incorrect: normalizeLookupText(incorrect),
        category,
        error_group: mapErrorCategoryToGroup(category),
        cefr_level: typeof r["level"] === "string" ? sanitizeDatasetText(r["level"]) : null,
        pattern_id:
          typeof r["pattern_id"] === "string" ? sanitizeDatasetText(r["pattern_id"]) : null,
        error_type:
          typeof r["error_type"] === "string" ? sanitizeDatasetText(r["error_type"]) : null,
        explanation_en:
          typeof r["explanation_en"] === "string" ? sanitizeDatasetText(r["explanation_en"]) : null,
        explanation_vi:
          typeof r["explanation_vi"] === "string" ? sanitizeDatasetText(r["explanation_vi"]) : null,
        practice_prompt:
          typeof r["practice_prompt"] === "string"
            ? sanitizeDatasetText(r["practice_prompt"])
            : null,
        lesson: typeof r["lesson"] === "string" ? sanitizeDatasetText(r["lesson"]) : null,
        source_id: sanitizeDatasetText(r["source_id"]) || "original",
        license: sanitizeDatasetText(r["license"]) || "original-project-content",
      });
    }
    if (rows.length > 0) {
      await sql`
        INSERT INTO public.error_patterns ${sql(
          rows as never,
          "id",
          "incorrect",
          "correct",
          "normalized_incorrect",
          "category",
          "error_group",
          "cefr_level",
          "pattern_id",
          "error_type",
          "explanation_en",
          "explanation_vi",
          "practice_prompt",
          "lesson",
          "source_id",
          "license",
        )}
        ON CONFLICT (id) DO UPDATE SET
          correct = EXCLUDED.correct,
          explanation_vi = EXCLUDED.explanation_vi,
          explanation_en = EXCLUDED.explanation_en,
          error_group = EXCLUDED.error_group
      `;
      imported += rows.length;
    }
  } else if (recordType === "dictionary_entry") {
    const rows: Record<string, unknown>[] = [];
    for (const r of batch) {
      const id = sanitizeDatasetText(r["id"]);
      const term = sanitizeDatasetText(r["term"]);
      const definition = sanitizeDatasetText(r["definition"]);
      if (!id || !term || !definition || seenKeys.has(id)) {
        skipped++;
        continue;
      }
      seenKeys.add(id);
      rows.push({
        id,
        term,
        normalized_term: normalizeLookupText(term),
        definition,
        familiarity_rank: r["familiarity_rank"] != null ? Number(r["familiarity_rank"]) : null,
        familiarity_score: r["familiarity_score"] != null ? Number(r["familiarity_score"]) : null,
        source_id: sanitizeDatasetText(r["source_id"]) || "linguabase",
        license: sanitizeDatasetText(r["license"]) || "CC0-1.0",
      });
    }
    if (rows.length > 0) {
      await sql`
        INSERT INTO public.dictionary_entries ${sql(
          rows as never,
          "id",
          "term",
          "normalized_term",
          "definition",
          "familiarity_rank",
          "familiarity_score",
          "source_id",
          "license",
        )}
        ON CONFLICT (id) DO UPDATE SET
          definition = EXCLUDED.definition,
          familiarity_rank = EXCLUDED.familiarity_rank
      `;
      imported += rows.length;
    }
  } else {
    // grammar_exercise, vocabulary, collocation, idiom, phrasal_verb, confusing_word, verb_form, paraphrase, translation
    const rows: Record<string, unknown>[] = [];
    for (const r of batch) {
      const id = sanitizeDatasetText(r["id"]);
      const itemType = sanitizeDatasetText(r["type"]) || recordType;
      if (!id || seenKeys.has(id)) {
        skipped++;
        continue;
      }
      seenKeys.add(id);
      rows.push({
        id,
        item_type: itemType,
        category: typeof r["category"] === "string" ? sanitizeDatasetText(r["category"]) : null,
        topic: typeof r["topic"] === "string" ? sanitizeDatasetText(r["topic"]) : null,
        cefr_level: typeof r["level"] === "string" ? sanitizeDatasetText(r["level"]) : null,
        term: typeof r["term"] === "string" ? sanitizeDatasetText(r["term"]) : null,
        payload: JSON.stringify(r),
        source_id: sanitizeDatasetText(r["source_id"]) || "original",
        license: sanitizeDatasetText(r["license"]) || "original-project-content",
      });
    }
    if (rows.length > 0) {
      await sql`
        INSERT INTO public.knowledge_items ${sql(
          rows as never,
          "id",
          "item_type",
          "category",
          "topic",
          "cefr_level",
          "term",
          "payload",
          "source_id",
          "license",
        )}
        ON CONFLICT (id) DO UPDATE SET
          payload = EXCLUDED.payload,
          cefr_level = EXCLUDED.cefr_level,
          topic = EXCLUDED.topic
      `;
      imported += rows.length;
    }
  }

  return { imported, skipped, errors };
}

async function main() {
  const args = process.argv.slice(2);
  const includeDictionary = args.includes("--include-dictionary");
  const dryRun = args.includes("--dry-run");
  const dirArgIdx = args.indexOf("--dir");
  const cliDir = dirArgIdx >= 0 ? args[dirArgIdx + 1] : undefined;

  const cfg = loadConfig();
  const datasetDir = resolveDatasetDir(cliDir, cfg.datasetDir);
  if (!datasetDir) {
    console.error(
      "Could not locate dataset directory containing manifest.json. Pass --dir <path>.",
    );
    process.exit(1);
  }

  const manifest = JSON.parse(
    fs.readFileSync(path.join(datasetDir, "manifest.json"), "utf8"),
  ) as Manifest;

  // Ensure writing_prompt files are imported BEFORE essay (foreign key prompt_id -> writing_prompts.id)
  const orderedFiles = [...manifest.files].sort((a, b) => {
    const rank = (t: string) => (t === "writing_prompt" ? 0 : t === "essay" ? 1 : 2);
    return rank(a.type) - rank(b.type);
  });

  let sql: Sql | null = null;
  if (!dryRun) {
    if (!cfg.databaseUrl) {
      console.error("DATABASE_URL is required unless --dry-run is set.");
      process.exit(1);
    }
    const useSsl =
      cfg.dbSsl ||
      cfg.databaseUrl.includes("sslmode=require") ||
      cfg.databaseUrl.includes("neon.tech") ||
      cfg.databaseUrl.includes("supabase");
    sql = postgres(cfg.databaseUrl, { max: 2, ssl: useSsl ? "require" : false, prepare: false });
  }

  try {
    let totalImported = 0;
    let totalSkipped = 0;

    for (const fileInfo of orderedFiles) {
      if (fileInfo.optional_reference && !includeDictionary) {
        console.log(`[skip optional] ${fileInfo.path} (${fileInfo.records} records)`);
        continue;
      }

      const fullPath = path.join(datasetDir, fileInfo.path);
      if (!fs.existsSync(fullPath)) {
        console.warn(`[missing] ${fullPath}`);
        continue;
      }

      const seenIds = new Set<string>();
      let batch: Record<string, unknown>[] = [];
      let fileRead = 0;
      let fileImported = 0;
      let fileSkipped = 0;
      const errorSamples: string[] = [];

      for await (const obj of streamJsonArrayObjects<Record<string, unknown>>(fullPath)) {
        fileRead++;
        batch.push(obj);
        if (batch.length >= BATCH_SIZE) {
          if (dryRun) {
            fileImported += batch.length;
          } else if (sql) {
            try {
              const res = await upsertBatch(sql, fileInfo.type, batch, seenIds);
              fileImported += res.imported;
              fileSkipped += res.skipped;
            } catch (err) {
              errorSamples.push(err instanceof Error ? err.message : String(err));
            }
          }
          batch = [];
        }
      }

      if (batch.length > 0) {
        if (dryRun) {
          fileImported += batch.length;
        } else if (sql) {
          try {
            const res = await upsertBatch(sql, fileInfo.type, batch, seenIds);
            fileImported += res.imported;
            fileSkipped += res.skipped;
          } catch (err) {
            errorSamples.push(err instanceof Error ? err.message : String(err));
          }
        }
      }

      if (!dryRun && sql) {
        await sql`
          INSERT INTO public.dataset_import_logs
            (file_path, record_type, total_read, imported_count, skipped_count, error_count, errors_sample)
          VALUES
            (${fileInfo.path}, ${fileInfo.type}, ${fileRead}, ${fileImported}, ${fileSkipped}, ${errorSamples.length}, ${sql.json(errorSamples.slice(0, 10) as never)})
        `;
      }

      totalImported += fileImported;
      totalSkipped += fileSkipped;
      console.log(
        `[done] ${fileInfo.path}: read=${fileRead}, imported=${fileImported}, skipped=${fileSkipped}, errors=${errorSamples.length}`,
      );
    }

    console.log(
      `Import complete (${dryRun ? "DRY RUN" : "DB"}): totalImported=${totalImported}, totalSkipped=${totalSkipped}`,
    );
  } finally {
    if (sql) await sql.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error("Dataset import failed:", err);
  process.exit(1);
});
