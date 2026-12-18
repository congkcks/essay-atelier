import "dotenv/config";

export interface AppConfig {
  nodeEnv: string;
  port: number;
  host: string;
  appUrl: string;
  databaseUrl: string;
  directUrl: string;
  dbPoolMax: number;
  dbSsl: boolean;
  jwtSecret: string;
  jwtExpiresIn: string;
  jwtRefreshTtlDays: number;
  cookieSecure: boolean;
  shopAiKeyBaseUrl: string;
  shopAiKeyApiKey: string;
  shopAiKeyModel: string;
  shopAiKeyTimeoutMs: number;
  shopAiKeyMaxConcurrency: number;
  shopAiKeyModelsCacheTtlMs: number;
  gradingMaxOutputTokens: number;
  gradingCacheTtlMs: number;
  gradingCacheMaxItems: number;
  aiTestPageEnabled: boolean;
  aiProviderMode: "shopaikey_gemini" | "mock";
  aiBaseUrl: string;
  aiApiKey: string;
  aiModel: string;
  aiDeepModel: string;
  aiTimeoutMs: number;
  aiMaxRetries: number;
  aiMaxConcurrency: number;
  aiMaxOutputTokens: number;
  aiTemperature: number;
  aiFastMaxTokens: number;
  aiDeepMaxTokens: number;
  aiExplainMaxTokens: number;
  aiSampleMaxTokens: number;
  aiEnabled: boolean;
  aiCircuitBreakerThreshold: number;
  aiCircuitBreakerCooldownMs: number;
  aiDailyGlobalTokenBudget: number;
  aiMonthlyGlobalTokenBudget: number;
  aiInputCostPer1M: number;
  aiOutputCostPer1M: number;
  defaultDailyAiQuota: number;
  essayMinWords: number;
  essayMaxWords: number;
  rubricVersion: string;
  promptTemplateVersion: string;
  datasetDir: string;
}

function intEnv(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function floatEnv(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boolEnv(key: string, fallback: boolean): boolean {
  const raw = process.env[key]?.trim().toLowerCase();
  if (!raw) return fallback;
  return raw === "true" || raw === "1" || raw === "yes";
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV || "development";
  const shopAiKeyBaseUrl = (
    process.env.SHOPAIKEY_BASE_URL?.trim() || "https://api.shopaikey.com"
  ).replace(/\/+$/, "");
  const shopAiKeyApiKey = process.env.SHOPAIKEY_API_KEY?.trim() || "";
  const shopAiKeyModel = process.env.SHOPAIKEY_MODEL?.trim() || "auto";
  const shopAiKeyTimeoutMs = Math.max(
    3000,
    intEnv("SHOPAIKEY_TIMEOUT_MS", intEnv("AI_TIMEOUT_MS", 45000)),
  );
  const shopAiKeyMaxConcurrency = Math.min(
    5,
    Math.max(1, intEnv("SHOPAIKEY_MAX_CONCURRENCY", intEnv("AI_MAX_CONCURRENCY", 1))),
  );
  const shopAiKeyModelsCacheTtlMs = Math.max(
    10_000,
    intEnv("SHOPAIKEY_MODELS_CACHE_TTL_MS", 300_000),
  );
  const aiMaxOutputTokens = Math.min(4096, Math.max(64, intEnv("AI_MAX_OUTPUT_TOKENS", 512)));
  const aiTemperature = Math.min(2, Math.max(0, floatEnv("AI_TEMPERATURE", 0.2)));
  const gradingMaxOutputTokens = Math.min(
    1200,
    Math.max(128, intEnv("GRADING_MAX_OUTPUT_TOKENS", 600)),
  );

  const legacyModel = process.env.AI_MODEL?.trim() || shopAiKeyModel;

  return {
    nodeEnv,
    port: intEnv("PORT", 3000),
    host: process.env.HOST?.trim() || "0.0.0.0",
    appUrl:
      process.env.APP_URL?.trim() ||
      process.env.RENDER_EXTERNAL_URL?.trim() ||
      "http://localhost:3000",
    databaseUrl: process.env.DATABASE_URL?.trim() || "",
    directUrl: process.env.DIRECT_URL?.trim() || "",
    dbPoolMax: Math.min(20, Math.max(1, intEnv("DB_POOL_MAX", 5))),
    dbSsl: boolEnv("DB_SSL", nodeEnv === "production"),
    jwtSecret:
      process.env.JWT_SECRET?.trim() ||
      (nodeEnv === "production" ? "" : "dev-only-insecure-secret-change-me-32chars"),
    jwtExpiresIn: process.env.JWT_EXPIRES_IN?.trim() || "15m",
    jwtRefreshTtlDays: Math.min(90, Math.max(1, intEnv("JWT_REFRESH_TTL_DAYS", 14))),
    cookieSecure: boolEnv("COOKIE_SECURE", nodeEnv === "production"),
    shopAiKeyBaseUrl,
    shopAiKeyApiKey,
    shopAiKeyModel,
    shopAiKeyTimeoutMs,
    shopAiKeyMaxConcurrency,
    shopAiKeyModelsCacheTtlMs,
    gradingMaxOutputTokens,
    gradingCacheTtlMs: Math.max(10_000, intEnv("GRADING_CACHE_TTL_MS", 1_800_000)),
    gradingCacheMaxItems: Math.min(1000, Math.max(10, intEnv("GRADING_CACHE_MAX_ITEMS", 100))),
    aiTestPageEnabled: boolEnv("AI_TEST_PAGE_ENABLED", nodeEnv !== "production"),
    aiProviderMode: process.env.AI_PROVIDER_MODE?.trim() === "mock" ? "mock" : "shopaikey_gemini",
    aiBaseUrl: (process.env.AI_BASE_URL?.trim() || shopAiKeyBaseUrl).replace(/\/+$/, ""),
    aiApiKey: process.env.AI_API_KEY?.trim() || shopAiKeyApiKey,
    aiModel: legacyModel,
    aiDeepModel: process.env.AI_DEEP_MODEL?.trim() || legacyModel,
    aiTimeoutMs: Math.max(3000, intEnv("AI_TIMEOUT_MS", shopAiKeyTimeoutMs)),
    aiMaxRetries: Math.min(3, Math.max(0, intEnv("AI_MAX_RETRIES", 0))),
    aiMaxConcurrency: Math.min(
      5,
      Math.max(1, intEnv("AI_MAX_CONCURRENCY", shopAiKeyMaxConcurrency)),
    ),
    aiMaxOutputTokens,
    aiTemperature,
    aiFastMaxTokens: intEnv("AI_FAST_MAX_TOKENS", gradingMaxOutputTokens),
    aiDeepMaxTokens: intEnv("AI_DEEP_MAX_TOKENS", 850),
    aiExplainMaxTokens: intEnv("AI_EXPLAIN_MAX_TOKENS", 220),
    aiSampleMaxTokens: intEnv("AI_SAMPLE_MAX_TOKENS", 650),
    aiEnabled: boolEnv("AI_ENABLED", true),
    aiCircuitBreakerThreshold: Math.max(2, intEnv("AI_CIRCUIT_BREAKER_THRESHOLD", 5)),
    aiCircuitBreakerCooldownMs: Math.max(5000, intEnv("AI_CIRCUIT_BREAKER_COOLDOWN_MS", 60000)),
    aiDailyGlobalTokenBudget: intEnv("AI_DAILY_GLOBAL_TOKEN_BUDGET", 500000),
    aiMonthlyGlobalTokenBudget: intEnv("AI_MONTHLY_GLOBAL_TOKEN_BUDGET", 10000000),
    aiInputCostPer1M: floatEnv("AI_INPUT_COST_PER_1M", 0.15),
    aiOutputCostPer1M: floatEnv("AI_OUTPUT_COST_PER_1M", 0.6),
    defaultDailyAiQuota: intEnv("DEFAULT_DAILY_AI_QUOTA", 15),
    essayMinWords: intEnv("ESSAY_MIN_WORDS", 30),
    essayMaxWords: intEnv("ESSAY_MAX_WORDS", 1500),
    rubricVersion: process.env.GRADING_RUBRIC_VERSION?.trim() || "ielts-v1",
    promptTemplateVersion: process.env.GRADING_PROMPT_VERSION?.trim() || "v1.0",
    datasetDir: process.env.DATASET_DIR?.trim() || "",
  };
}
