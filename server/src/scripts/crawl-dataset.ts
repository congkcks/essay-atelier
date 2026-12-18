import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { normalizeLookupText, sanitizeDatasetText } from "../dataset/dataset-importer.lib";
import { LocalDatasetService } from "../dataset/local-dataset.service";

/**
 * Developer-only controlled dataset crawler & normalizer.
 * NEVER runs automatically on server startup or Render boot.
 * Fetches only explicitly allowed open-licensed datasets (CC-BY-4.0 / CC0) when invoked manually:
 *   npm run dataset:crawl
 */
async function main() {
  const args = new Set(process.argv.slice(2));
  const shouldFetchRemote = args.has("--fetch-remote");

  const local = new LocalDatasetService();
  await local.onModuleInit();
  const meta = await local.getMeta();

  console.log("=== Essay Atelier Dataset Audit & Controlled Crawler ===");
  console.log(`Total unified local prompts : ${meta.counts.total}`);
  console.log(`  - IELTS Task 1            : ${meta.counts.task1Count}`);
  console.log(`  - IELTS Task 2            : ${meta.counts.task2Count}`);
  console.log(`  - General English Writing : ${meta.counts.generalCount ?? 0}`);
  console.log(`  - Deduplicated / Skipped  : ${meta.counts.duplicateSkipped}`);
  console.log(`Sources                     : ${(meta.sourceIds ?? []).join(", ")}`);

  if (!shouldFetchRemote) {
    console.log(
      "\n[DRY AUDIT] Remote fetch skipped. Pass --fetch-remote to fetch additional open CC-BY prompts from HuggingFace/GitHub.",
    );
    return;
  }

  // Controlled fetch from approved open CC-BY-4.0 dataset (agentlans/introspective-writing-prompts sample)
  const url =
    "https://datasets-server.huggingface.co/rows?dataset=agentlans%2Fintrospective-writing-prompts&config=default&split=train&offset=520&length=40";
  console.log(`\nFetching approved CC-BY-4.0 slice: ${url}`);
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) {
    throw new Error(`Remote dataset server returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    rows?: Array<{ row?: { prompt?: string; topic?: string; type?: string } }>;
  };
  const existing = await local.listTopics({ page: 1, limit: 50 });
  const existingSet = new Set(existing.items.map((i) => normalizeLookupText(i.prompt)));

  const outRows: Array<Record<string, unknown>> = [];
  for (const r of data.rows ?? []) {
    const prompt = sanitizeDatasetText(r.row?.prompt);
    if (!prompt || prompt.length < 25) continue;
    const norm = normalizeLookupText(prompt);
    if (existingSet.has(norm)) continue;
    existingSet.add(norm);

    const hash = createHash("sha256").update(norm).digest("hex").slice(0, 16);
    outRows.push({
      id: `general-writing-crawl-${hash}`,
      version: 1,
      exam: "GENERAL_ENGLISH",
      task: null,
      writingType: "general-writing",
      type: sanitizeDatasetText(r.row?.type) || "reflective",
      category: sanitizeDatasetText(r.row?.topic) || "everyday-life",
      title: prompt.slice(0, 72),
      prompt,
      minWords: 80,
      recommendedMinutes: 15,
      source: {
        id: "agentlans",
        name: "agentlans/introspective-writing-prompts",
        url: "https://huggingface.co/datasets/agentlans/introspective-writing-prompts",
        license: "CC-BY-4.0",
        type: "synthetic-practice",
      },
      tags: ["crawled", "general-writing"],
    });
  }

  const outPath = path.resolve(
    process.cwd(),
    "datasetwrting/resources/datasets/general-writing/general-writing-crawled.json",
  );
  fs.writeFileSync(outPath, JSON.stringify(outRows, null, 2));
  console.log(`Saved ${outRows.length} normalized prompts to ${outPath}`);
}

main().catch((err) => {
  console.error("Crawler failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
