// @vitest-environment node
import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiModule } from "../ai/ai.module";
import { AiProviderModule } from "../ai-provider/ai-provider.module";
import { ShopAiKeyGeminiService } from "../ai-provider/shopaikey-gemini.service";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../db/database.module";
import { DatabaseService } from "../db/database.service";
import { DatasetModule } from "../dataset/dataset.module";
import { QuotaModule } from "../quota/quota.module";
import { TopicsModule } from "../topics/topics.module";
import { WritingModule } from "../writing/writing.module";

const SAMPLE_MODELS = [
  {
    name: "models/gemini-2.5-flash-lite",
    displayName: "Gemini 2.5 Flash-Lite",
    supportedGenerationMethods: ["generateContent"],
  },
];

describe("Full Platform Integration: Unified Dataset, Zero-DB Fallbacks & Writing Tools", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env.NODE_ENV = "development";
    process.env.AI_TEST_PAGE_ENABLED = "true";
    process.env.DATASET_DIR = "auto";
    process.env.SHOPAIKEY_BASE_URL = "https://api.shopaikey.com";
    process.env.SHOPAIKEY_API_KEY = "sk-test-platform-key-99999";
    process.env.SHOPAIKEY_MODEL = "auto";
    process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("loads unified 777 prompts, local dataset knowledge fallbacks, and writing tools with cache", async () => {
    let generateCalls = 0;
    globalThis.fetch = vi.fn(async (url) => {
      const u = String(url);
      if (u.endsWith("/v1beta/models")) {
        return new Response(JSON.stringify({ models: SAMPLE_MODELS }), { status: 200 });
      }
      if (u.includes(":generateContent")) {
        generateCalls++;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  role: "model",
                  parts: [
                    {
                      text: JSON.stringify({
                        correctedText: "Many people believe environment protection is important.",
                        summaryVi: "Đã sửa lỗi chia động từ và chính tả.",
                        issues: [
                          {
                            type: "grammar",
                            original: "Many people believes",
                            correction: "Many people believe",
                            explanationVi: "Chủ ngữ số nhiều dùng believe.",
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
            usageMetadata: {
              promptTokenCount: 55,
              candidatesTokenCount: 40,
              totalTokenCount: 95,
              thoughtsTokenCount: 0,
            },
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch: ${u}`);
    }) as unknown as typeof fetch;

    const moduleRef = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        AuthModule,
        DatasetModule,
        TopicsModule,
        WritingModule,
        QuotaModule,
        AiProviderModule,
        AiModule,
      ],
    })
      .overrideProvider(DatabaseService)
      .useValue({ isConfigured: false, ping: async () => ({ ok: false, latencyMs: 0 }) })
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    moduleRef.get(ShopAiKeyGeminiService).clearCaches();

    // 1. Unified Topic API loads all 777 deduplicated topics across Task 1, Task 2 & General English
    const metaRes = await request(app.getHttpServer()).get("/api/topics/meta").expect(200);
    expect(metaRes.body.counts.total).toBe(777);
    expect(metaRes.body.counts.task1Count).toBe(118);
    expect(metaRes.body.counts.task2Count).toBe(158);
    expect(metaRes.body.counts.generalCount).toBe(501);

    // 2. Daily challenge & random topic work with 0 AI calls
    const dailyRes = await request(app.getHttpServer()).get("/api/topics/daily").expect(200);
    expect(dailyRes.body.ieltsPrompt).toBeTruthy();
    expect(dailyRes.body.generalPrompt).toBeTruthy();

    const randomRes = await request(app.getHttpServer())
      .get("/api/topics/random?task=1&examModule=academic")
      .expect(200);
    expect(randomRes.body.task).toBe(1);
    expect(generateCalls).toBe(0);

    // 3. Zero-DB dataset endpoints (errors, grammar, vocabulary, dictionary, samples)
    const errRes = await request(app.getHttpServer()).get("/api/dataset/errors?limit=5").expect(200);
    expect(errRes.body.items.length).toBe(5);

    const gramRes = await request(app.getHttpServer()).get("/api/dataset/grammar?limit=3").expect(200);
    expect(gramRes.body.items.length).toBe(3);

    const dictRes = await request(app.getHttpServer()).get("/api/dataset/dictionary?q=ab").expect(200);
    expect(dictRes.body.items.length).toBeGreaterThan(0);

    const samplesRes = await request(app.getHttpServer()).get("/api/dataset/samples?limit=2").expect(200);
    expect(samplesRes.body.items.length).toBe(2);

    // 4. Auth public config
    const authCfg = await request(app.getHttpServer()).get("/api/auth/config").expect(200);
    expect(authCfg.body.authMode).toBe("nestjs_jwt_refresh");
    expect(authCfg.body.databaseConfigured).toBe(false);

    // 5. Grammar Checker local (0 AI calls)
    const localGrammar = await request(app.getHttpServer())
      .post("/api/tools/grammar-check")
      .send({ text: "Many peoples believes enviroment is important.", useAi: false })
      .expect(200);
    expect(localGrammar.body.source).toBe("local");
    expect(localGrammar.body.localAnalysis.issues.length).toBeGreaterThanOrEqual(2);
    expect(generateCalls).toBe(0);

    // 6. Grammar Checker AI + LRU cache hit on identical request
    const aiGrammar1 = await request(app.getHttpServer())
      .post("/api/tools/grammar-check")
      .send({ text: "Many people believes this.", mode: "grammar", useAi: true })
      .expect(200);
    expect(aiGrammar1.body.source).toBe("ai");
    expect(aiGrammar1.body.usage.totalTokenCount).toBe(95);
    expect(generateCalls).toBe(1);

    const aiGrammar2 = await request(app.getHttpServer())
      .post("/api/tools/grammar-check")
      .send({ text: "Many people believes this.", mode: "grammar", useAi: true })
      .expect(200);
    expect(aiGrammar2.body.source).toBe("cache");
    expect(aiGrammar2.body.cacheHit).toBe(true);
    expect(aiGrammar2.body.usage.totalTokenCount).toBe(0);
    expect(generateCalls).toBe(1);

    await app.close();
  });
});
