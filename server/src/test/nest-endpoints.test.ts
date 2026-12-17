// @vitest-environment node
import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { HttpException, HttpStatus, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import request from "supertest";
import { AiProviderModule } from "../ai-provider/ai-provider.module";
import { AiProviderService } from "../ai-provider/ai-provider.service";
import { AuthModule } from "../auth/auth.module";
import { AuthService } from "../auth/auth.service";
import {
  CacheModule,
  CacheService,
  computeGradingCacheKey,
  normalizeContentForHash,
  sha256Hex,
} from "../cache/cache.module";
import { DatabaseModule } from "../db/database.module";
import { DatabaseService } from "../db/database.service";
import { GradingController, GradingService } from "../grading/grading.module";
import { HealthModule } from "../health/health.module";
import { JobsService } from "../jobs/jobs.module";
import { QuotaModule, QuotaService } from "../quota/quota.module";
import { WritingService } from "../writing/writing.module";

describe("NestJS Grading & Health API Integration (Mocked DB + Mock AI)", () => {
  it("health endpoint responds OK without calling AI, and unknown /api routes return 404 JSON", async () => {
    process.env.AI_PROVIDER_MODE = "mock";
    process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

    const fakeDbService = {
      isConfigured: true,
      ping: async () => ({ ok: true, latencyMs: 1 }),
      db: {},
    };

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuthModule, HealthModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(fakeDbService)
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    const healthRes = await request(app.getHttpServer()).get("/api/health").expect(200);
    expect(healthRes.body.status).toBe("ok");
    expect(healthRes.body.database.ok).toBe(true);

    await request(app.getHttpServer()).get("/api/does-not-exist").expect(404);
    await app.close();
  });

  it("enforces Branch 1 validation, Branch 2 cache hit, Branch 3 dedup, and Branch 4 quota guard", async () => {
    process.env.AI_PROVIDER_MODE = "mock";
    process.env.AI_MODEL = "gpt-4o-mini";
    process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

    let aiCallCount = 0;
    let quotaRemaining = 2;
    const cacheStore = new Map<string, Record<string, unknown>>();
    const activeJobRows: Array<Record<string, unknown>> = [];
    const subRows: Array<Record<string, unknown>> = [];
    let counter = 1;

    const makeChain = (rows: Array<Record<string, unknown>>) => {
      const chain: Record<string, unknown> = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: async () => rows,
      };
      return chain;
    };

    const fakeDb = {
      select: () => {
        const ctx: { tableName?: string } = {};
        const chain: Record<string, unknown> = {
          from: (tbl: unknown) => {
            // Distinguish select calls lightly by schema table reference or activeJobRows
            ctx.tableName = String(
              (tbl as { [key: symbol]: string })?.[Symbol.for("drizzle:Name")] ?? "",
            );
            return chain;
          },
          where: () => chain,
          orderBy: () => chain,
          limit: async () => {
            if (ctx.tableName === "writing_prompts") {
              return [
                {
                  id: "prompt-1",
                  task: 2,
                  examModule: "academic",
                  questionType: "opinion",
                  prompt: "Discuss education.",
                  minWords: 250,
                  version: 1,
                },
              ];
            }
            if (ctx.tableName === "users") {
              return [{ cefrLevel: "B2" }];
            }
            if (ctx.tableName === "grading_jobs") {
              return activeJobRows.slice(-1);
            }
            if (ctx.tableName === "submissions") {
              return subRows.slice(-1);
            }
            return [];
          },
        };
        return chain;
      },
      insert: () => ({
        values: (val: Record<string, unknown>) => ({
          returning: async () => {
            const row = { id: `id-${counter++}`, ...val, createdAt: new Date() };
            if ("idempotencyKey" in val) activeJobRows.push(row);
            else subRows.push(row);
            return [row];
          },
        }),
      }),
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [],
          }),
        }),
      }),
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(fakeDb),
    };
    void makeChain;

    const fakeCacheService = {
      getGradingCache: async (key: string) => cacheStore.get(key) ?? null,
      setGradingCache: async (entry: Record<string, unknown>) => {
        cacheStore.set(String(entry["cacheKey"]), entry);
      },
    };

    const fakeQuotaService = {
      getRuntimeSettings: async () => ({
        aiEnabled: true,
        fastModeEnabled: true,
        deepModeEnabled: true,
        defaultDailyQuota: 15,
        minWords: 30,
        maxWords: 1500,
        fastMaxTokens: 450,
        deepMaxTokens: 850,
        aiConcurrency: 2,
        dailyGlobalTokenBudget: 500000,
        monthlyGlobalTokenBudget: 10000000,
      }),
      reserveQuota: async () => {
        if (quotaRemaining <= 0) {
          throw new HttpException(
            { code: "USER_QUOTA_EXCEEDED", message: "Hết lượt chấm AI hôm nay." },
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
        quotaRemaining--;
        return "2026-12-17";
      },
      commitQuota: async () => {},
      releaseQuota: async () => {
        quotaRemaining++;
      },
    };

    const fakeAiProvider = {
      logUsage: async () => {},
      completeJson: async () => {
        aiCallCount++;
        return {
          data: {
            scores: { tr: 6.5, cc: 6.5, lr: 6.0, gra: 6.5 },
            comments: { tr: "Good", cc: "Good", lr: "Fair", gra: "Good" },
            summary: "Solid essay",
            errors: [],
            tips: ["Add examples"],
          },
          model: "mock",
          inputTokens: 100,
          outputTokens: 80,
          reasoningTokens: 0,
          latencyMs: 5,
        };
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuthModule, CacheModule, QuotaModule, AiProviderModule],
      controllers: [GradingController],
      providers: [
        GradingService,
        {
          provide: JobsService,
          useValue: {
            claimJobById: async () => null, // Keep job pending during dedup test
          },
        },
        {
          provide: WritingService,
          useValue: {
            analyzeLocal: async () => ({
              wordCount: 40,
              sentenceCount: 2,
              paragraphCount: 1,
              avgSentenceLength: 20,
              lexicalDiversity: 0.8,
              repeatedWords: [],
              issues: [],
            }),
          },
        },
      ],
    })
      .overrideProvider(DatabaseService)
      .useValue({ isConfigured: true, db: fakeDb })
      .overrideProvider(CacheService)
      .useValue(fakeCacheService)
      .overrideProvider(QuotaService)
      .useValue(fakeQuotaService)
      .overrideProvider(AiProviderService)
      .useValue(fakeAiProvider)
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    const authService = moduleRef.get(AuthService);
    const token = authService.signToken({
      id: "user-123",
      email: "learner@test.com",
      displayName: "Learner",
      role: "user",
    });

    // 1. Short invalid essay rejected immediately (400, 0 AI calls)
    await request(app.getHttpServer())
      .post("/api/grading/submit")
      .set("Authorization", `Bearer ${token}`)
      .send({ promptId: "prompt-1", content: "Too short essay." })
      .expect(400);
    expect(aiCallCount).toBe(0);

    // 2. Local mode works with 0 AI calls
    const validEssay =
      "Education plays a central and transformative role in shaping modern society. When secondary schools teach practical life skills alongside core academic subjects, young graduates are far better prepared for everyday financial decisions, career challenges, and active civic participation.";
    const localRes = await request(app.getHttpServer())
      .post("/api/grading/submit")
      .set("Authorization", `Bearer ${token}`)
      .send({ promptId: "prompt-1", content: validEssay, mode: "local" })
      .expect(202);
    expect(localRes.body.mode).toBe("local");
    expect(aiCallCount).toBe(0);

    // 3. First AI submission creates pending job; second identical submission deduplicates (Branch 3)
    const firstSubmit = await request(app.getHttpServer())
      .post("/api/grading/submit")
      .set("Authorization", `Bearer ${token}`)
      .send({ promptId: "prompt-1", content: validEssay, mode: "fast" })
      .expect(202);
    expect(firstSubmit.body.deduplicated).toBe(false);
    expect(firstSubmit.body.jobId).toBeTruthy();

    const secondSubmit = await request(app.getHttpServer())
      .post("/api/grading/submit")
      .set("Authorization", `Bearer ${token}`)
      .send({ promptId: "prompt-1", content: validEssay, mode: "fast" })
      .expect(202);
    expect(secondSubmit.body.deduplicated).toBe(true);
    expect(secondSubmit.body.jobId).toBe(firstSubmit.body.jobId);

    // 4. Cache hit returns immediately with 0 AI calls (Branch 2)
    const cKey = computeGradingCacheKey({
      userId: "user-123",
      promptId: "prompt-1",
      promptVersion: 1,
      cefrLevel: "B2",
      mode: "fast",
      rubricVersion: "ielts-v1",
      promptTemplateVersion: "v1.0",
      model: "gpt-4o-mini",
      contentSha256: sha256Hex(normalizeContentForHash(validEssay)),
    });
    cacheStore.set(cKey, {
      cacheKey: cKey,
      overallBand: "6.5",
      taskScore: "6.5",
      coherenceScore: "6.5",
      lexicalScore: "6.0",
      grammarScore: "6.5",
      model: "gpt-4o-mini",
      rubricVersion: "ielts-v1",
      promptTemplateVersion: "v1.0",
      aiFeedback: { mode: "fast", summary: "Cached", comments: {}, errors: [], tips: [] },
    });

    const hitRes = await request(app.getHttpServer())
      .post("/api/grading/submit")
      .set("Authorization", `Bearer ${token}`)
      .send({ promptId: "prompt-1", content: validEssay, mode: "fast" })
      .expect(202);
    expect(hitRes.body.cacheHit).toBe(true);
    expect(aiCallCount).toBe(0);

    // 5. Quota exceeded returns 429 cleanly (Branch 4)
    quotaRemaining = 0;
    activeJobRows.length = 0;
    const newEssay =
      validEssay +
      " Furthermore, consistent practice builds lasting confidence in academic writing.";
    await request(app.getHttpServer())
      .post("/api/grading/submit")
      .set("Authorization", `Bearer ${token}`)
      .send({ promptId: "prompt-1", content: newEssay, mode: "fast" })
      .expect(429);
    expect(aiCallCount).toBe(0);

    await app.close();
  });
});
