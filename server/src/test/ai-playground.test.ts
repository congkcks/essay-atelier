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
import { AuthService } from "../auth/auth.service";
import { DatabaseModule } from "../db/database.module";
import { DatabaseService } from "../db/database.service";
import { HealthModule } from "../health/health.module";
import { TopicsModule } from "../topics/topics.module";

const MOCK_MODELS = [
  {
    name: "models/gemini-2.5-pro",
    displayName: "Gemini 2.5 Pro",
    supportedGenerationMethods: ["generateContent"],
  },
  {
    name: "models/gemini-2.5-flash",
    displayName: "Gemini 2.5 Flash",
    supportedGenerationMethods: ["generateContent"],
  },
  {
    name: "models/gemini-2.5-flash-lite",
    displayName: "Gemini 2.5 Flash-Lite",
    supportedGenerationMethods: ["generateContent"],
  },
  {
    name: "models/text-embedding-004",
    displayName: "Text Embedding 004",
    supportedGenerationMethods: ["embedContent"],
  },
];

describe("Stage 1: Chat AI Playground & /api/ai/* Endpoints", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env.NODE_ENV = "development";
    process.env.AI_TEST_PAGE_ENABLED = "true";
    process.env.AI_PROVIDER_MODE = "shopaikey_gemini";
    process.env.SHOPAIKEY_BASE_URL = "https://api.shopaikey.com";
    process.env.SHOPAIKEY_API_KEY = "";
    process.env.SHOPAIKEY_MODEL = "auto";
    process.env.AI_TIMEOUT_MS = "5000";
    process.env.AI_MAX_OUTPUT_TOKENS = "512";
    process.env.AI_TEMPERATURE = "0.2";
    process.env.AI_MAX_CONCURRENCY = "1";
    process.env.AI_MAX_RETRIES = "0";
    process.env.DATASET_DIR = "ielts-writing-dataset";
    process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  async function createTestApp() {
    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuthModule, AiProviderModule, TopicsModule, HealthModule, AiModule],
    })
      .overrideProvider(DatabaseService)
      .useValue({ isConfigured: false, ping: async () => ({ ok: false, latencyMs: 0 }) })
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    return { app, moduleRef };
  }

  it("handles missing API key gracefully without crashing or calling fetch", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const { app } = await createTestApp();

    const statusRes = await request(app.getHttpServer()).get("/api/ai/status").expect(200);
    expect(statusRes.body.apiKeyConfigured).toBe(false);
    expect(statusRes.body.configured).toBe(false);
    expect(statusRes.body.maxOutputTokens).toBe(512);
    expect(statusRes.body.temperature).toBe(0.2);

    const testRes = await request(app.getHttpServer()).post("/api/ai/test").send({}).expect(400);
    expect(testRes.body.code).toBe("MISSING_API_KEY");

    const chatRes = await request(app.getHttpServer())
      .post("/api/ai/chat")
      .send({ message: "Hello" })
      .expect(400);
    expect(chatRes.body.code).toBe("MISSING_API_KEY");
    expect(fetchSpy).not.toHaveBeenCalled();

    // Topics endpoint still works from local dataset without DB or AI key
    const topicsRes = await request(app.getHttpServer()).get("/api/topics?limit=3").expect(200);
    expect(topicsRes.body.items.length).toBe(3);

    await app.close();
  });

  it("tests connection, caches models, chats in single & conversation modes, and returns sanitized debug + usage", async () => {
    process.env.SHOPAIKEY_API_KEY = "sk-shopaikey-live-secret-998877";
    let modelsCalls = 0;
    let generateCalls = 0;
    let lastGenerateBody: Record<string, unknown> | null = null;

    globalThis.fetch = vi.fn(async (url, init) => {
      const u = String(url);
      if (u.endsWith("/v1beta/models")) {
        modelsCalls++;
        expect(init?.headers).toMatchObject({
          Authorization: "Bearer sk-shopaikey-live-secret-998877",
        });
        return new Response(JSON.stringify({ models: MOCK_MODELS }), { status: 200 });
      }
      if (u.includes(":generateContent")) {
        generateCalls++;
        lastGenerateBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            modelVersion: "gemini-2.5-flash-lite-001",
            candidates: [
              {
                finishReason: "STOP",
                content: {
                  role: "model",
                  parts: [
                    { thought: true, text: "Hidden internal thought" },
                    { text: "Hello! Here is a concise grammar tip." },
                  ],
                },
              },
            ],
            usageMetadata: {
              promptTokenCount: 42,
              candidatesTokenCount: 11,
              totalTokenCount: 61,
              thoughtsTokenCount: 8,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    }) as unknown as typeof fetch;

    const { app, moduleRef } = await createTestApp();
    moduleRef.get(ShopAiKeyGeminiService).clearCaches();

    // 1. POST /api/ai/test fetches and selects Flash-Lite
    const testRes = await request(app.getHttpServer()).post("/api/ai/test").send({}).expect(200);
    expect(testRes.body.ok).toBe(true);
    expect(testRes.body.selectedModel.id).toBe("gemini-2.5-flash-lite");
    expect(modelsCalls).toBe(1);

    // 2. GET /api/ai/models uses cache
    const modelsRes = await request(app.getHttpServer()).get("/api/ai/models").expect(200);
    expect(modelsRes.body.fromCache).toBe(true);
    expect(modelsCalls).toBe(1);

    // 3. Reject empty message with 0 generateContent calls
    await request(app.getHttpServer()).post("/api/ai/chat").send({ message: "   " }).expect(400);
    expect(generateCalls).toBe(0);

    // 4. Single-turn chat
    const chatRes = await request(app.getHttpServer())
      .post("/api/ai/chat")
      .send({
        message: "Check grammar: She go to school.",
        model: "auto",
        mode: "single",
        includeDebug: true,
      })
      .expect(200);

    expect(chatRes.body.ok).toBe(true);
    expect(chatRes.body.reply).toBe("Hello! Here is a concise grammar tip.");
    expect(chatRes.body.model).toBe("gemini-2.5-flash-lite");
    expect(chatRes.body.httpStatus).toBe(200);
    expect(chatRes.body.finishReason).toBe("STOP");
    expect(chatRes.body.generateContentCalls).toBe(1);
    expect(chatRes.body.usage).toEqual({
      promptTokenCount: 42,
      candidatesTokenCount: 11,
      totalTokenCount: 61,
      thoughtsTokenCount: 8,
      cachedContentTokenCount: 0,
    });
    expect(JSON.stringify(chatRes.body.debug)).not.toContain("sk-shopaikey-live-secret-998877");
    expect(modelsCalls).toBe(1);
    expect(generateCalls).toBe(1);

    // 5. Conversation mode bounds history to max 6 turns & sends selected topic only
    const topicsRes = await request(app.getHttpServer()).get("/api/topics?limit=1").expect(200);
    const topicId = topicsRes.body.items[0].id as string;

    const longHistory = Array.from({ length: 10 }, (_, idx) => ({
      role: idx % 2 === 0 ? "user" : "model",
      text: `Turn ${idx}`,
    }));

    const convRes = await request(app.getHttpServer())
      .post("/api/ai/chat")
      .send({
        message: "Please review my thesis statement.",
        mode: "conversation",
        history: longHistory,
        topicId,
      })
      .expect(200);

    expect(convRes.body.historyTurnsSent).toBe(6);
    const sentContents = (lastGenerateBody?.["contents"] as Array<{ role: string }>) ?? [];
    expect(sentContents.length).toBe(7); // 6 history turns + 1 current user turn

    await app.close();
  });

  it("propagates provider errors accurately without fake AI fallback and enforces production guard", async () => {
    process.env.SHOPAIKEY_API_KEY = "sk-shopaikey-invalid-secret";
    globalThis.fetch = vi.fn(
      async () => new Response("Invalid token", { status: 401 }),
    ) as unknown as typeof fetch;

    const { app, moduleRef } = await createTestApp();
    moduleRef.get(ShopAiKeyGeminiService).clearCaches();

    const errRes = await request(app.getHttpServer())
      .post("/api/ai/chat")
      .send({ message: "Hello" })
      .expect(401);
    expect(errRes.body.code).toBe("AUTH_ERROR");
    expect(errRes.body.ok).toBe(false);

    // Production guard checks
    process.env.NODE_ENV = "production";
    await request(app.getHttpServer()).get("/api/ai/status").expect(401);

    const authService = moduleRef.get(AuthService);
    const userToken = authService.signToken({
      id: "u1",
      email: "user@test.com",
      displayName: "User",
      role: "user",
    });
    await request(app.getHttpServer())
      .get("/api/ai/status")
      .set("Authorization", `Bearer ${userToken}`)
      .expect(403);

    await app.close();
  });
});
