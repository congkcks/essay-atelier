import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { loadConfig } from "../config/env";

async function main() {
  const cfg = loadConfig();
  const migrationUrl = process.env.DIRECT_URL?.trim() || cfg.databaseUrl;
  if (!migrationUrl) {
    console.error("Error: DIRECT_URL or DATABASE_URL is required to run migrations.");
    process.exit(1);
  }

  const useSsl =
    cfg.dbSsl ||
    migrationUrl.includes("sslmode=require") ||
    migrationUrl.includes("neon.tech") ||
    migrationUrl.includes("supabase");

  const sql = postgres(migrationUrl, {
    max: 1,
    ssl: useSsl ? "require" : false,
    prepare: false,
  });

  try {
    const migrationPath = path.resolve(process.cwd(), "drizzle/migrations/0001_margin_core.sql");
    const ddl = fs.readFileSync(migrationPath, "utf-8");
    await sql.unsafe(ddl);

    const supabaseSetupPath = path.resolve(process.cwd(), "server/src/db/supabase-setup.sql");
    if (fs.existsSync(supabaseSetupPath)) {
      const supaSql = fs.readFileSync(supabaseSetupPath, "utf-8");
      await sql.unsafe(supaSql);
    }

    // Seed default system settings idempotently
    const defaults: Record<string, unknown> = {
      runtime: {
        aiEnabled: cfg.aiEnabled,
        fastModeEnabled: true,
        deepModeEnabled: true,
        defaultDailyQuota: cfg.defaultDailyAiQuota,
        minWords: cfg.essayMinWords,
        maxWords: cfg.essayMaxWords,
        fastMaxTokens: cfg.aiFastMaxTokens,
        deepMaxTokens: cfg.aiDeepMaxTokens,
        aiConcurrency: cfg.aiMaxConcurrency,
        dailyGlobalTokenBudget: cfg.aiDailyGlobalTokenBudget,
        monthlyGlobalTokenBudget: cfg.aiMonthlyGlobalTokenBudget,
      },
      rubric: {
        version: cfg.rubricVersion,
        promptTemplateVersion: cfg.promptTemplateVersion,
        criteria: [
          { code: "TR", name: "Task Response / Achievement", weight: 0.25 },
          { code: "CC", name: "Coherence & Cohesion", weight: 0.25 },
          { code: "LR", name: "Lexical Resource", weight: 0.25 },
          { code: "GRA", name: "Grammatical Range & Accuracy", weight: 0.25 },
        ],
      },
    };

    for (const [key, value] of Object.entries(defaults)) {
      await sql`
        INSERT INTO public.system_settings (key, value)
        VALUES (${key}, ${sql.json(value as never)})
        ON CONFLICT (key) DO NOTHING
      `;
    }

    console.log("Migration 0001_margin_core.sql and default settings applied successfully.");
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
