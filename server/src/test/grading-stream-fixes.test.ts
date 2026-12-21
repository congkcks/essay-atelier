// @vitest-environment node
import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { z } from "zod";
import { AiProviderModule } from "../ai-provider/ai-provider.module";
import { supportsThinkingBudgetConfig } from "../ai-provider/model-selector";
import { ShopAiKeyGeminiService } from "../ai-provider/shopaikey-gemini.service";
import { ShopAiKeyError } from "../ai-provider/shopaikey-gemini.types";
import { AuthModule } from "../auth/auth.module";
import { AuthService } from "../auth/auth.service";
import { CacheModule, CacheService, computeGradingCacheKey } from "../cache/cache.module";
import { DatabaseModule } from "../db/database.module";
import { DatabaseService } from "../db/database.service";
import { gradingJobs, submissions, users, writingPrompts } from "../db/schema";
import { GradingController, GradingService } from "../grading/grading.module";
import { JobsService } from "../jobs/jobs.module";
import { QuotaModule, QuotaService } from "../quota/quota.module";
import { TopicsService } from "../topics/topics.service";
import { WritingModule } from "../writing/writing.module";

describe("Grading Bugfixes (404, 400, 500) & SSE Stream Regression Suite", () => {
  it("enables thinkingBudget=0 compatibility for both Gemini 2.5 and 3.x Flash models", () => {
    expect(supportsThinkingBudgetConfig("gemini-2.5-flash-lite")).toBe(true);
    expect(supportsThinkingBudgetConfig("gemini-3.5-flash-lite")).toBe(true);
    expect(supportsThinkingBudgetConfig("gemini-3.8-flash")).toBe(true);
    expect(supportsThinkingBudgetConfig("gemini-1.5-flash")).toBe(false);
  });

  it("QuotaService.reserveQuota never passes raw Date instances to Drizzle raw sql filter templates", async () => {
    process.env.AI_ENABLED = "true";
    const pgDialect = new PgDialect();
    let compiledDailyParams: unknown[] = [];

    const inspectSqlChain = (rows: unknown[]) => {
      const chain = {
        from: () => chain,
        where: () => chain,
        limit: async () => rows,
        then: (res: (v: unknown) => unknown) => Promise.resolve(rows).then(res),
      };
      return chain;
    };

    const fakeDb = {
      select: (proj?: Record<string, unknown>) => {
        if (proj && "dailyTokens" in proj) {
          const compiled = pgDialect.sqlToQuery(proj["dailyTokens"] as never);
          compiledDailyParams = compiled.params;
          return inspectSqlChain([{ dailyTokens: 0, monthlyTokens: 0 }]);
        }
        return inspectSqlChain([{ dailyAiQuota: 15, cnt: 0 }]);
      },
      transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          select: () => inspectSqlChain([{ dailyAiQuota: 15, cnt: 0 }]),
          insert: () => ({ values: () => ({ onConflictDoNothing: async () => [] }) }),
          update: () => ({ set: () => ({ where: () => ({ returning: async () => [{ id: "q1" }] }) }) }),
        }),
    };

    const quota = new QuotaService({ isConfigured: true, db: fakeDb } as never);
    const quotaDate = await quota.reserveQuota("11111111-1111-1111-1111-111111111111", "fast");
    expect(quotaDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(compiledDailyParams.length).toBeGreaterThan(0);
    expect(compiledDailyParams.every((p) => typeof p === "string" && !(p instanceof Date))).toBe(true);
  });

  it("resolves /api/grading/sample-essay without 404 when prompt exists only in local dataset", async () => {
    process.env.AI_PROVIDER_MODE = "mock";
    process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

    let ensureCalledWith: string | null = null;
    const mockTopics = {
      getDatasetSamples: async () => ({
        items: [
          {
            id: "ds-sample-1",
            essay: "Sample dataset essay content spanning academic reasoning...",
            wordCount: 260,
            scores: { mean: 7.5 },
            scoreOrigin: "verified_sample",
            humanVerified: true,
            license: "open",
          },
        ],
      }),
      ensurePromptInDb: async (id: string) => {
        ensureCalledWith = id;
        return { id, prompt: "Test prompt", task: 2, examModule: "academic", questionType: "opinion", minWords: 250 };
      },
    };

    const emptyDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [],
            orderBy: () => ({ limit: async () => [] }),
          }),
        }),
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuthModule, QuotaModule, CacheModule, WritingModule, AiProviderModule],
      controllers: [GradingController],
      providers: [
        GradingService,
        { provide: TopicsService, useValue: mockTopics },
        { provide: JobsService, useValue: { claimJobById: async () => null } },
      ],
    })
      .overrideProvider(DatabaseService)
      .useValue({ isConfigured: true, ping: async () => ({ ok: true, latencyMs: 1 }), db: emptyDb })
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    try {
      const token = moduleRef.get(AuthService).signToken({
        id: "11111111-1111-1111-1111-111111111111",
        email: "test@example.com",
        displayName: "Tester",
        role: "user",
      });

      const res = await request(app.getHttpServer())
        .post("/api/grading/sample-essay")
        .set("Cookie", [`margin_token=${token}`])
        .send({ promptId: "local-dataset-only-id", targetBand: 7.5 })
        .expect(201);

      expect(res.body.source).toBe("dataset");
      expect(res.body.sample.essay).toContain("Sample dataset essay");
      expect(ensureCalledWith).toBeNull(); // Returned directly from dataset without unnecessary DB insert
    } finally {
      await app.close();
    }
  });

  it("streams SSE progress, local_analysis, preliminary_scores, and completed events via POST /api/grading/submit-stream", async () => {
    process.env.AI_PROVIDER_MODE = "mock";
    process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

    const fakePrompt = {
      id: "prompt-stream-1",
      task: 2,
      examModule: "academic",
      questionType: "opinion",
      topic: "Education",
      prompt: "Universities should teach both academic and workplace skills.",
      minWords: 250,
      version: 1,
      figure: null,
      bulletPoints: null,
    };

    const fakeSubmissionRow = {
      id: "22222222-2222-2222-2222-222222222222",
      userId: "11111111-1111-1111-1111-111111111111",
      promptId: "prompt-stream-1",
      versionNumber: 1,
      content: "essay content",
      contentSha256: "abc",
      wordCount: 45,
      durationSeconds: 120,
      gradingMode: "fast",
      status: "processing",
      overallBand: null,
      taskScore: null,
      coherenceScore: null,
      lexicalScore: null,
      grammarScore: null,
      localAnalysis: {},
      aiFeedback: null,
      cacheHit: false,
      rubricVersion: "ielts-v1",
      promptTemplateVersion: "v1.0",
      createdAt: new Date(),
      gradedAt: null,
    };

    const fakeJobRow = {
      id: "33333333-3333-3333-3333-333333333333",
      userId: "11111111-1111-1111-1111-111111111111",
      submissionId: fakeSubmissionRow.id,
      idempotencyKey: "idem",
      cacheKey: "ckey",
      mode: "fast",
      status: "processing",
      quotaReserved: true,
      createdAt: new Date(),
    };

    const makeTableChain = (rows: unknown[]) => {
      const c = {
        from: (tbl: unknown) => {
          if (tbl === writingPrompts) return makeTableChain([fakePrompt]);
          if (tbl === users) return makeTableChain([{ cefrLevel: "B2", dailyAiQuota: 15 }]);
          if (tbl === submissions || tbl === gradingJobs) return makeTableChain([]);
          return c;
        },
        where: () => c,
        orderBy: () => c,
        limit: async () => rows,
        then: (res: (v: unknown) => unknown) => Promise.resolve(rows).then(res),
      };
      return c;
    };

    const fakeDb = {
      select: (proj?: Record<string, unknown>) => {
        if (proj && "dailyTokens" in proj) return makeTableChain([{ dailyTokens: 0, monthlyTokens: 0 }]);
        if (proj && "cnt" in proj) return makeTableChain([{ cnt: 0 }]);
        return makeTableChain([]);
      },
      insert: () => ({
        values: () => ({
          onConflictDoNothing: async () => [],
          returning: async () => [fakeSubmissionRow],
        }),
      }),
      update: () => ({
        set: (patch: Record<string, unknown>) => ({
          where: () => ({
            returning: () => ({
              then: (res: (v: unknown) => unknown) =>
                Promise.resolve([{ ...fakeSubmissionRow, ...patch }]).then(res),
            }),
            then: (res: (v: unknown) => unknown) => Promise.resolve([]).then(res),
          }),
        }),
      }),
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        let txInsertCount = 0;
        return fn({
          select: (proj?: Record<string, unknown>) => {
            if (proj && "cnt" in proj) return makeTableChain([{ cnt: 0 }]);
            if (proj && "dailyAiQuota" in proj) return makeTableChain([{ dailyAiQuota: 15 }]);
            return makeTableChain([]);
          },
          insert: () => ({
            values: () => ({
              onConflictDoNothing: async () => [],
              returning: async () => {
                txInsertCount++;
                return [txInsertCount === 1 ? fakeSubmissionRow : fakeJobRow];
              },
            }),
          }),
          update: () => ({
            set: () => ({
              where: () => ({ returning: async () => [{ id: "q1" }] }),
            }),
          }),
        });
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuthModule, QuotaModule, CacheModule, WritingModule, AiProviderModule],
      controllers: [GradingController],
      providers: [
        GradingService,
        { provide: JobsService, useValue: { claimJobById: async () => null } },
      ],
    })
      .overrideProvider(DatabaseService)
      .useValue({ isConfigured: true, ping: async () => ({ ok: true, latencyMs: 1 }), db: fakeDb })
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    try {
      const token = moduleRef.get(AuthService).signToken({
        id: "11111111-1111-1111-1111-111111111111",
        email: "stream@example.com",
        displayName: "Streamer",
        role: "user",
      });

      const res = await request(app.getHttpServer())
        .post("/api/grading/submit-stream")
        .set("Cookie", [`margin_token=${token}`])
        .send({
          promptId: "prompt-stream-1",
          mode: "fast",
          content:
            "Education plays a central role in shaping future career readiness and social mobility. When students learn both critical theory and applied problem solving, they adapt faster to economic change and contribute productively to society.",
        })
        .expect(200);

      expect(res.headers["content-type"]).toContain("text/event-stream");
      expect(res.text).toContain("event: job");
      expect(res.text).toContain("event: progress");
      expect(res.text).toContain("event: local_analysis");
      expect(res.text).toContain("event: preliminary_scores");
      expect(res.text).toContain('"isPreliminary":true');
      expect(res.text).toContain("event: completed");
    } finally {
      await app.close();
    }
  });

  const origFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it("reads a final SSE data line without a newline and makes only one generation call", async () => {
    process.env.SHOPAIKEY_API_KEY = "sk-test-valid-mock-key-123456";
    process.env.SHOPAIKEY_BASE_URL = "https://api.shopaikey.com";
    process.env.SHOPAIKEY_MODEL = "gemini-3.8-flash";
    let generations = 0;
    globalThis.fetch = async (url) => {
      if (String(url).endsWith("/v1beta/models")) {
        return Response.json({
          models: [{ name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] }],
        });
      }
      generations++;
      const line = (text: string, finishReason?: string) =>
        "data: " + JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] });
      return new Response(line('{"summary":"') + "\n\n" + line('Rõ ý."}', "STOP"), {
        headers: { "content-type": "text/event-stream" },
      });
    };
    const result = await new ShopAiKeyGeminiService().generateContentStreamJson({
      userPrompt: "Test essay",
      schema: z.object({ summary: z.string() }),
    });
    expect(result.data.summary).toBe("Rõ ý.");
    expect(result.finishReason).toBe("STOP");
    expect(generations).toBe(1);
  });

  it("NEVER auto-falls back to :generateContent after SSE stream receives tokens (prevents double billing)", async () => {
    process.env.SHOPAIKEY_API_KEY = "sk-test-valid-mock-key-123456";
    process.env.SHOPAIKEY_BASE_URL = "https://api.shopaikey.com";
    process.env.SHOPAIKEY_MODEL = "gemini-3.8-flash";

    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith("/v1beta/models")) {
        return new Response(
          JSON.stringify({
            models: [{ name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      // Stream returns HTTP 200 SSE with 1 partial chunk + usageMetadata, then truncates before closing JSON
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          const chunk = JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"scores":{"tr":6.5,' }] }, finishReason: "MAX_TOKENS" }],
            usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 15, totalTokenCount: 315 },
          });
          controller.enqueue(encoder.encode(`data: ${chunk}\n\n`));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" },
      });
    }) as typeof fetch;

    const svc = new ShopAiKeyGeminiService();
    let caught: unknown;
    try {
      await svc.generateContentStreamJson({
        userPrompt: "Test essay",
        schema: z.object({ scores: z.object({ tr: z.number() }) }),
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ShopAiKeyError);
    const err = caught as ShopAiKeyError;
    expect(err.dispatched).toBe(true);
    expect(err.tokensReceived).toBe(true);
    expect(err.streamPhase).toBe("mid_stream");
    expect(err.partialUsage?.totalTokenCount).toBe(315);
    // Must ONLY have 1 model list call + 1 stream call (ZERO :generateContent fallback!)
    const genCalls = calls.filter((u) => /generateContent/i.test(u));
    expect(genCalls).toHaveLength(1);
    expect(genCalls[0]).toContain(":streamGenerateContent");
  });

  it("allows safe pre-billing fallback to :generateContent when :streamGenerateContent returns 404", async () => {
    process.env.SHOPAIKEY_API_KEY = "sk-test-valid-mock-key-123456";
    process.env.SHOPAIKEY_BASE_URL = "https://api.shopaikey.com";
    process.env.SHOPAIKEY_MODEL = "gemini-3.8-flash";

    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith("/v1beta/models")) {
        return new Response(
          JSON.stringify({
            models: [{ name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes(":streamGenerateContent")) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"ok":true}' }] } }],
          usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 5, totalTokenCount: 25 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    const svc = new ShopAiKeyGeminiService();
    const res = await svc.generateContentStreamJson({
      userPrompt: "ping",
      schema: z.object({ ok: z.boolean() }),
    });
    expect(res.data.ok).toBe(true);
    expect(calls.some((u) => u.includes(":streamGenerateContent"))).toBe(true);
    expect(calls.some((u) => u.includes(":generateContent"))).toBe(true);
  });

  it("strictly isolates L1 & L2 grading cache per userId without cross-account leakage", async () => {
    const cache = new CacheService({ isConfigured: false, db: {} } as never);
    const keyA = computeGradingCacheKey({
      userId: "user-a",
      promptId: "p1",
      promptVersion: 1,
      cefrLevel: "B2",
      mode: "fast",
      rubricVersion: "ielts-v1",
      promptTemplateVersion: "v1.0",
      model: "gemini-3.8-flash",
      contentSha256: "hash1",
    });
    const keyB = computeGradingCacheKey({
      userId: "user-b",
      promptId: "p1",
      promptVersion: 1,
      cefrLevel: "B2",
      mode: "fast",
      rubricVersion: "ielts-v1",
      promptTemplateVersion: "v1.0",
      model: "gemini-3.8-flash",
      contentSha256: "hash1",
    });

    expect(keyA).not.toBe(keyB);
    await cache.setGradingCache({
      cacheKey: keyA,
      userId: "user-a",
      promptId: "p1",
      contentSha256: "hash1",
      gradingMode: "fast",
      model: "gemini-3.8-flash",
      rubricVersion: "ielts-v1",
      promptTemplateVersion: "v1.0",
      overallBand: "7.5",
      taskScore: "7.5",
      coherenceScore: "7.5",
      lexicalScore: "7.5",
      grammarScore: "7.5",
      aiFeedback: { summary: "Private to user A" },
    });

    expect(cache.getL1Cache(keyA, "user-a")?.overallBand).toBe("7.5");
    expect(cache.getL1Cache(keyA, "user-b")).toBeNull();
    expect(cache.getL1Cache(keyB, "user-b")).toBeNull();
  });

  it("refunds reserved quota on transaction failure and deduplicates on 23505 race condition", async () => {
    process.env.AI_ENABLED = "true";
    process.env.AI_PROVIDER_MODE = "mock";
    let releasedCount = 0;

    const fakePrompt = {
      id: "prompt-race-1",
      task: 2,
      examModule: "academic",
      questionType: "opinion",
      prompt: "Discuss education.",
      minWords: 250,
      version: 1,
    };

    const makeEmptyChain = (rows: unknown[]) => {
      const c = {
        from: (t: unknown) => {
          if (t === writingPrompts) return makeEmptyChain([fakePrompt]);
          if (t === users) return makeEmptyChain([{ cefrLevel: "B2" }]);
          return c;
        },
        where: () => c,
        orderBy: () => c,
        limit: async () => rows,
      };
      return c;
    };

    // Case 1: Transaction rejects with 23505 unique race conflict -> refunds quota and returns existing job
    const raceJob = {
      id: "job-race-existing",
      submissionId: "sub-race-existing",
      status: "processing",
    };

    let jobSelectCalls = 0;
    const raceDb = {
      select: () => ({
        from: (t: unknown) => {
          if (t === writingPrompts) return makeEmptyChain([fakePrompt]);
          if (t === users) return makeEmptyChain([{ cefrLevel: "B2" }]);
          if (t === gradingJobs) {
            return {
              where: () => ({
                orderBy: () => ({
                  limit: async () => {
                    jobSelectCalls++;
                    // 1st check passes pre-tx dedup; 2nd check after 23505 finds concurrent winner
                    return jobSelectCalls === 1 ? [] : [raceJob];
                  },
                }),
              }),
            };
          }
          return makeEmptyChain([]);
        },
      }),
      transaction: async () => {
        throw Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
      },
    };

    const mockQuota = {
      getRuntimeSettings: async () => ({
        aiEnabled: true,
        fastModeEnabled: true,
        deepModeEnabled: true,
        defaultDailyQuota: 15,
        minWords: 30,
        maxWords: 1500,
        fastMaxTokens: 550,
        deepMaxTokens: 850,
        aiConcurrency: 2,
        dailyGlobalTokenBudget: 500000,
        monthlyGlobalTokenBudget: 10000000,
      }),
      todayDateUtc: () => "2026-12-18",
      reserveQuota: async () => "2026-12-18",
      releaseQuota: async () => {
        releasedCount++;
      },
      commitQuota: async () => {},
    };

    const cache = new CacheService({ isConfigured: false, db: {} } as never);
    const service = new GradingService(
      { isConfigured: true, hasRealPool: false, db: raceDb } as never,
      {} as never,
      cache,
      mockQuota as never,
      {} as never,
      { analyzeLocal: async () => ({ wordCount: 40, sentenceCount: 2, paragraphCount: 1, avgSentenceLength: 20, lexicalDiversity: 0.9, repeatedWords: [], issues: [] }) } as never,
    );

    const raceRes = await service.submitForGrading("user-race", {
      promptId: "prompt-race-1",
      mode: "fast",
      content:
        "Education helps learners gain practical knowledge, strengthen analytical skills, collaborate effectively across diverse teams, and prepare thoughtfully for long-term careers in rapidly evolving industries around the modern global economy while contributing meaningfully to local communities.",
    });

    expect(raceRes.deduplicated).toBe(true);
    expect(raceRes.jobId).toBe("job-race-existing");
    expect(releasedCount).toBe(1);
  });
});
