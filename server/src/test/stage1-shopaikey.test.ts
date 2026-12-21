// @vitest-environment node
import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AiLabModule } from "../ai-lab/ai-lab.module";
import { AiProviderModule } from "../ai-provider/ai-provider.module";
import { extractTextFromGeminiResponse } from "../ai-provider/gemini-response-parser";
import { selectModelFromList } from "../ai-provider/model-selector";
import { ShopAiKeyGeminiService } from "../ai-provider/shopaikey-gemini.service";
import { ShopAiKeyError } from "../ai-provider/shopaikey-gemini.types";
import { AuthModule } from "../auth/auth.module";
import { AuthService } from "../auth/auth.service";
import { validateSubmissionInput } from "../writing/local-analyzer";
import { CacheModule, GRADING_RESULT_CACHE } from "../cache/cache.module";
import { InMemoryLruGradingCache, type IGradingResultCache } from "../cache/grading-cache.interface";
import { DatabaseModule } from "../db/database.module";
import { DatabaseService } from "../db/database.service";
import { LocalDatasetService } from "../dataset/local-dataset.service";

const SAMPLE_MODELS = [
  {
    name: "models/gemini-2.5-pro",
    displayName: "Gemini 2.5 Pro",
    inputTokenLimit: 1048576,
    outputTokenLimit: 65536,
    supportedGenerationMethods: ["generateContent", "countTokens"],
  },
  {
    name: "models/gemini-2.5-flash-preview-05-20",
    displayName: "Gemini 2.5 Flash Preview",
    inputTokenLimit: 1048576,
    outputTokenLimit: 65536,
    supportedGenerationMethods: ["generateContent"],
  },
  {
    name: "models/gemini-2.5-flash",
    displayName: "Gemini 2.5 Flash",
    inputTokenLimit: 1048576,
    outputTokenLimit: 65536,
    supportedGenerationMethods: ["generateContent"],
  },
  {
    name: "models/gemini-2.5-flash-lite",
    displayName: "Gemini 2.5 Flash-Lite",
    inputTokenLimit: 1048576,
    outputTokenLimit: 65536,
    supportedGenerationMethods: ["generateContent"],
  },
  {
    name: "models/text-embedding-004",
    displayName: "Text Embedding 004",
    supportedGenerationMethods: ["embedContent"],
  },
];

const VALID_ESSAY =
  "Secondary schools play a vital role in preparing teenagers for independent adulthood. " +
  "Teaching household finance equips students with practical budgeting, saving, and debt-avoidance habits before they leave home. " +
  "For example, learners who understand compound interest and monthly expense tracking are far less likely to accumulate high-interest credit card debt. " +
  "Therefore, financial literacy should be integrated into the core curriculum alongside mathematics.";

function makeGeminiOkResponse(jsonPayload: unknown) {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            role: "model",
            parts: [
              { thought: true, text: "Internal reasoning that must be excluded." },
              { text: JSON.stringify(jsonPayload) },
            ],
          },
        },
      ],
      usageMetadata: {
        promptTokenCount: 210,
        candidatesTokenCount: 115,
        totalTokenCount: 335,
        thoughtsTokenCount: 10,
      },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("Stage 1: ShopAIKey Gemini Integration, Dataset & Grading Engine", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env.NODE_ENV = "development";
    process.env.AI_TEST_PAGE_ENABLED = "true";
    process.env.SHOPAIKEY_BASE_URL = "https://api.shopaikey.com";
    process.env.SHOPAIKEY_API_KEY = "test-shopaikey-secret-token-12345";
    process.env.SHOPAIKEY_MODEL = "auto";
    process.env.SHOPAIKEY_TIMEOUT_MS = "5000";
    process.env.SHOPAIKEY_MAX_CONCURRENCY = "1";
    process.env.DATASET_DIR = "ielts-writing-dataset";
    process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("prioritizes stable Flash-Lite over Flash and never auto-selects Pro, preview, or embeddings", () => {
    const res = selectModelFromList(SAMPLE_MODELS, "auto");
    expect(res.selectedModel?.id).toBe("gemini-2.5-flash-lite");

    const onlyProAndPreview = selectModelFromList(
      [SAMPLE_MODELS[0]!, SAMPLE_MODELS[1]!, SAMPLE_MODELS[4]!],
      "auto",
    );
    expect(onlyProAndPreview.selectedModel).toBeNull();

    // Real ShopAIKey proxy shape where supportedGenerationMethods is null
    const shopAiKeyStyle = selectModelFromList(
      [
        { name: "gemini-3.5-flash", supportedGenerationMethods: undefined },
        { name: "gemini-3.5-flash-lite", supportedGenerationMethods: undefined },
        { name: "gemini-nano-banana-3", supportedGenerationMethods: undefined },
        { name: "gemini-3.1-pro-preview", supportedGenerationMethods: undefined },
      ],
      "auto",
    );
    expect(shopAiKeyStyle.selectedModel?.id).toBe("gemini-3.5-flash-lite");
    expect(
      shopAiKeyStyle.models.find((m) => m.id === "gemini-nano-banana-3")?.supportsGenerateContent,
    ).toBe(false);
  });

  it("handles missing API key without sending any network request", async () => {
    process.env.SHOPAIKEY_API_KEY = "";
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const svc = new ShopAiKeyGeminiService();
    await expect(svc.listModels()).rejects.toMatchObject({ code: "MISSING_API_KEY" });
    await expect(
      svc.generateContentJson({
        userPrompt: "ping",
        schema: z.object({ ok: z.boolean() }),
      }),
    ).rejects.toMatchObject({ code: "MISSING_API_KEY" });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("handles 401/403 invalid API key, 402 credit error, empty models, and unsupported models", async () => {
    const svc = new ShopAiKeyGeminiService();

    // 401 Auth Error
    globalThis.fetch = vi.fn(
      async () => new Response("Unauthorized", { status: 401 }),
    ) as unknown as typeof fetch;
    await expect(svc.listModels({ forceRefresh: true })).rejects.toMatchObject({
      code: "AUTH_ERROR",
      httpStatus: 401,
    });

    // 402 Payment / Credit Error
    globalThis.fetch = vi.fn(
      async () => new Response("Insufficient credit", { status: 402 }),
    ) as unknown as typeof fetch;
    await expect(svc.listModels({ forceRefresh: true })).rejects.toMatchObject({
      code: "PAYMENT_REQUIRED",
      httpStatus: 402,
    });

    // Empty model list
    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ models: [] }), { status: 200 }),
    ) as unknown as typeof fetch;
    await expect(svc.resolveModel()).rejects.toMatchObject({
      code: "NO_ELIGIBLE_MODEL",
    });

    // Model does not support generateContent
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ models: [SAMPLE_MODELS[4]] }), { status: 200 }),
    ) as unknown as typeof fetch;
    svc.clearCaches();
    await expect(svc.resolveModel("text-embedding-004")).rejects.toMatchObject({
      code: "MODEL_UNSUPPORTED",
    });
  });

  it("handles request timeout without blind auto-retry and adapts once on 400 unsupported responseSchema", async () => {
    const svc = new ShopAiKeyGeminiService();

    // Timeout (AbortError) -> fails cleanly after 1 generateContent call (no retry)
    let generateCalls = 0;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes("/v1beta/models?")) {
        return new Response(JSON.stringify({ models: SAMPLE_MODELS }), { status: 200 });
      }
      if (String(url).endsWith("/v1beta/models")) {
        return new Response(JSON.stringify({ models: SAMPLE_MODELS }), { status: 200 });
      }
      generateCalls++;
      const err = new Error("Aborted");
      err.name = "AbortError";
      throw err;
    }) as unknown as typeof fetch;

    await expect(
      svc.generateContentJson({
        userPrompt: "ping",
        schema: z.object({ ok: z.boolean() }),
      }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(generateCalls).toBe(1);

    // 400 unsupported responseSchema compatibility adjustment
    svc.clearCaches();
    let genAttempt = 0;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).endsWith("/v1beta/models")) {
        return new Response(JSON.stringify({ models: SAMPLE_MODELS }), { status: 200 });
      }
      genAttempt++;
      if (genAttempt === 1) {
        return new Response("Unknown field responseSchema in generationConfig", { status: 400 });
      }
      return makeGeminiOkResponse({ ok: true });
    }) as unknown as typeof fetch;

    const okRes = await svc.generateContentJson({
      userPrompt: "ping",
      schema: z.object({ ok: z.boolean() }),
      responseMimeType: "application/json",
      responseSchema: { type: "OBJECT", properties: { ok: { type: "BOOLEAN" } } },
    });
    expect(okRes.data).toEqual({ ok: true });
    expect(okRes.compatibilityFallbackUsed).toBe(true);
    expect(genAttempt).toBe(2);
  });

  it("handles invalid JSON, safety block, MAX_TOKENS cutoff, and excludes thought parts", () => {
    // Safety block
    expect(() =>
      extractTextFromGeminiResponse(
        { candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] },
        "gemini-2.5-flash-lite",
      ),
    ).toThrowError(ShopAiKeyError);

    // MAX_TOKENS cutoff
    try {
      extractTextFromGeminiResponse(
        { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "{partial" }] } }] },
        "gemini-2.5-flash-lite",
      );
      throw new Error("Expected throw");
    } catch (e) {
      expect((e as ShopAiKeyError).code).toBe("MAX_TOKENS_TRUNCATED");
    }

    // Thought part excluded from text output
    const extracted = extractTextFromGeminiResponse(
      {
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [
                { thought: true, text: "let me think..." },
                { text: '{"ok":true}' },
              ],
            },
          },
        ],
      },
      "gemini-2.5-flash-lite",
    );
    expect(extracted.text).toBe('{"ok":true}');
  });

  it.each(["Liên kết đoạn mạch lạc.", 6.5])("validates, deduplicates and caches grading with one AI call for comments.cc=%s", async (cc) => {
    let modelsFetchCount = 0;
    let generateFetchCount = 0;

    globalThis.fetch = vi.fn(async (url, init) => {
      const u = String(url);
      if (u.endsWith("/v1beta/models")) {
        modelsFetchCount++;
        return new Response(JSON.stringify({ models: SAMPLE_MODELS }), { status: 200 });
      }
      if (u.includes(":generateContent")) {
        generateFetchCount++;
        // Small delay so concurrent deduplication test overlaps in flight
        await new Promise((r) => setTimeout(r, 40));
        expect(init?.headers).toMatchObject({
          Authorization: "Bearer test-shopaikey-secret-token-12345",
        });
        return makeGeminiOkResponse({
          scores: { tr: 7.0, cc: 7.0, lr: 6.5, gra: 7.0 },
          comments: {
            tr: "Trả lời đúng trọng tâm câu hỏi.",
            cc,
            lr: "Từ vựng phù hợp ngữ cảnh học thuật.",
            gra: "Cấu trúc câu chính xác.",
          },
          summary: "Bài viết tốt, lập luận rõ ràng.",
          errors: [
            {
              code: "V",
              original: "core curriculum",
              correction: "mandatory school curriculum",
              note: "Có thể diễn đạt cụ thể hơn.",
            },
          ],
          tips: ["Bổ sung thêm ví dụ thực tế để tăng tính thuyết phục."],
        });
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    }) as unknown as typeof fetch;

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuthModule, CacheModule, AiProviderModule, AiLabModule],
    })
      .overrideProvider(DatabaseService)
      .useValue({ isConfigured: false, ping: async () => ({ ok: false, latencyMs: 0 }) })
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    // 1. Opening status + browsing topics + selecting a topic produces ZERO AI calls & ZERO tokens
    const statusRes = await request(app.getHttpServer()).get("/api/ai-lab/status").expect(200);
    expect(statusRes.body.provider.apiKeyConfigured).toBe(true);
    expect(statusRes.body.provider.maskedApiKey).not.toContain("12345");
    expect(statusRes.body.dataset.counts.total).toBe(184);

    const topicsRes = await request(app.getHttpServer())
      .get("/api/ai-lab/topics?limit=5")
      .expect(200);
    expect(topicsRes.body.items.length).toBe(5);
    const firstTopicId = topicsRes.body.items[0].id as string;
    expect(topicsRes.body.items[0].levelLabel).toBe("Chưa xác định");

    await request(app.getHttpServer()).get(`/api/ai-lab/topics/${firstTopicId}`).expect(200);
    expect(modelsFetchCount).toBe(0);
    expect(generateFetchCount).toBe(0);

    // 2. Reject empty essay, over-limit essay, and non-existent topicId (0 AI calls)
    await request(app.getHttpServer())
      .post("/api/ai-lab/grade")
      .send({ topicId: firstTopicId, essay: "   " })
      .expect(400);

    const hugeEssay = Array.from({ length: 1600 }, () => "education").join(" ");
    await request(app.getHttpServer())
      .post("/api/ai-lab/grade")
      .send({ topicId: firstTopicId, essay: hugeEssay })
      .expect(400);

    await request(app.getHttpServer())
      .post("/api/ai-lab/grade")
      .send({ topicId: "non_existent_topic_id", essay: VALID_ESSAY })
      .expect(404);

    expect(generateFetchCount).toBe(0);

    // 3. Invalid JSON from provider throws 502 without fabricating fake results
    const cache = moduleRef.get<IGradingResultCache>(GRADING_RESULT_CACHE);
    await cache.clear();
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).endsWith("/v1beta/models")) {
        modelsFetchCount++;
        return new Response(JSON.stringify({ models: SAMPLE_MODELS }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: "not-json" }] } }],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    await request(app.getHttpServer())
      .post("/api/ai-lab/grade")
      .send({ topicId: firstTopicId, essay: VALID_ESSAY })
      .expect(502);

    // Restore valid mock fetch
    globalThis.fetch = origFetch;

    // 4. Two concurrent identical grading calls -> only ONE generateContent call (dedup!)
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/ai-lab/grade")
        .send({ topicId: firstTopicId, essay: VALID_ESSAY }),
      request(app.getHttpServer())
        .post("/api/ai-lab/grade")
        .send({ topicId: firstTopicId, essay: VALID_ESSAY }),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.body.scores.cc).toBe(7);
    expect(r1.body.comments.cc).toBe(
      typeof cc === "number" ? "AI chưa cung cấp nhận xét bằng lời cho tiêu chí này." : cc,
    );
    expect(generateFetchCount).toBe(1);
    expect(r1.body.deduplicated || r2.body.deduplicated).toBe(true);
    expect(r1.body.usage.totalTokenCount).toBe(335);
    expect(r1.body.errors[0].verifiedInText).toBe(true);

    // 5. Re-submitting identical essay hits LRU cache -> 0 new generateContent calls
    const r3 = await request(app.getHttpServer())
      .post("/api/ai-lab/grade")
      .send({ topicId: firstTopicId, essay: VALID_ESSAY, gradingMode: "quick", idempotencyKey: "k-3" })
      .expect(200);
    expect(r3.body.cacheHit).toBe(true);
    expect(r3.body.comments.cc).toBe(r1.body.comments.cc);
    expect(r3.body.usage.totalTokenCount).toBe(0);
    expect(r3.body.historicalUsage.totalTokenCount).toBe(335);
    expect(generateFetchCount).toBe(1);
    // Model list was cached across all calls
    expect(modelsFetchCount).toBe(1);

    // 5b. Telemetry tracks AI calls, cache hits, dedup, and live tokens accurately (never double-counting cache hit tokens)
    const statusAfter = await request(app.getHttpServer()).get("/api/ai-lab/status").expect(200);
    expect(statusAfter.body.telemetry.cacheHits).toBe(1);
    expect(statusAfter.body.telemetry.deduplicatedRequests).toBe(1);
    expect(statusAfter.body.telemetry.successfulAiCalls).toBe(1);
    expect(statusAfter.body.telemetry.invalidJsonErrors).toBe(1);
    expect(statusAfter.body.telemetry.tokensConsumed.totalTokenCount).toBe(335);

    // 5c. Local-only mode runs with 0 AI calls
    const localRes = await request(app.getHttpServer())
      .post("/api/ai-lab/grade")
      .send({ topicId: firstTopicId, essay: VALID_ESSAY, gradingMode: "local" })
      .expect(200);
    expect(localRes.body.gradingMode).toBe("local");
    expect(localRes.body.usage.totalTokenCount).toBe(0);
    expect(generateFetchCount).toBe(1);

    // 6. Production guard blocks unauthorized access
    process.env.NODE_ENV = "production";
    await request(app.getHttpServer()).get("/api/ai-lab/status").expect(401);

    const authService = moduleRef.get(AuthService);
    const learnerToken = authService.signToken({
      id: "u1",
      email: "learner@test.com",
      displayName: "Learner",
      role: "user",
    });
    await request(app.getHttpServer())
      .get("/api/ai-lab/status")
      .set("Authorization", `Bearer ${learnerToken}`)
      .expect(403);

    await app.close();
  });

  it("evicts oldest entries when InMemoryLruGradingCache reaches maxItems", async () => {
    const lru = new InMemoryLruGradingCache(2, 60_000);
    const dummy = (id: string) => ({
      cacheKey: id,
      topicId: "t1",
      model: "gemini-2.5-flash-lite",
      rubricVersion: "ielts-v1",
      promptTemplateVersion: "v1.0",
      overallBand: 6.5,
      scores: { tr: 6.5, cc: 6.5, lr: 6.5, gra: 6.5 },
      comments: { tr: "a", cc: "a", lr: "a", gra: "a" },
      summary: "ok",
      errors: [],
      tips: [],
      localAnalysis: {
        wordCount: 40,
        sentenceCount: 2,
        paragraphCount: 1,
        avgSentenceLength: 20,
        lexicalDiversity: 0.7,
        repeatedWords: [],
        issues: [],
      },
      finishReason: "STOP",
      usage: {
        promptTokenCount: 10,
        candidatesTokenCount: 10,
        totalTokenCount: 20,
        thoughtsTokenCount: 0,
        cachedContentTokenCount: 0,
      },
      createdAt: new Date().toISOString(),
    });

    await lru.set("k1", dummy("k1"));
    await lru.set("k2", dummy("k2"));
    await lru.get("k1"); // refresh k1 so k2 is oldest
    await lru.set("k3", dummy("k3"));

    expect(await lru.get("k2")).toBeNull();
    expect(await lru.get("k1")).not.toBeNull();
    expect(await lru.get("k3")).not.toBeNull();
  });

  it("LocalDatasetService preloads index on onModuleInit without loading sample essays into RAM", async () => {
    const ds = new LocalDatasetService();
    await ds.onModuleInit();
    const meta = await ds.getMeta();
    expect(meta.datasetAvailable).toBe(true);
    expect(meta.counts.total).toBe(184);
    expect(meta.counts.task1Count).toBe(26);
    expect(meta.counts.task2Count).toBe(158);
  });

  it("parses Retry-After on 429, opens circuit breaker after consecutive failures, and avoids false language rejection", async () => {
    process.env.AI_CIRCUIT_BREAKER_THRESHOLD = "2";
    process.env.AI_CIRCUIT_BREAKER_COOLDOWN_MS = "60000";

    const svc = new ShopAiKeyGeminiService();
    let genCalls = 0;

    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).endsWith("/v1beta/models")) {
        return new Response(JSON.stringify({ models: SAMPLE_MODELS }), { status: 200 });
      }
      genCalls++;
      if (genCalls === 1) {
        return new Response("Rate limit", {
          status: 429,
          headers: { "Retry-After": "12" },
        });
      }
      return new Response("Upstream down", { status: 503 });
    }) as unknown as typeof fetch;

    await expect(
      svc.generateContentJson({ userPrompt: "ping", schema: z.object({ ok: z.boolean() }) }),
    ).rejects.toMatchObject({ code: "RATE_LIMIT", retryAfterSeconds: 12 });

    await expect(
      svc.generateContentJson({ userPrompt: "ping", schema: z.object({ ok: z.boolean() }) }),
    ).rejects.toMatchObject({ code: "PROVIDER_ERROR" });

    // Circuit breaker is now OPEN -> 3rd call fails immediately without hitting fetch
    const callsBeforeCircuitOpen = genCalls;
    await expect(
      svc.generateContentJson({ userPrompt: "ping", schema: z.object({ ok: z.boolean() }) }),
    ).rejects.toMatchObject({ code: "CIRCUIT_OPEN" });
    expect(genCalls).toBe(callsBeforeCircuitOpen);

    // Uncertain English essay (all ASCII content words, no function words) should NOT be auto-rejected
    const uncertainEssay = Array.from({ length: 32 }, (_, i) => `lexicalword${i}`).join(" ");
    const val = validateSubmissionInput(uncertainEssay, 30, 1500);
    expect(val.valid).toBe(true);
    expect(val.languageUncertain).toBe(true);
  });
});
