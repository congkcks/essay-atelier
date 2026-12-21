// @vitest-environment node
import "reflect-metadata";
import { AuthService } from "../auth/auth.service";
import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { traceRequest } from "../performance";
import cookieParser from "cookie-parser";
import { PgDialect } from "drizzle-orm/pg-core";
import request from "supertest";
import { AuthModule } from "../auth/auth.module";
import { CacheModule, CacheService, computeGradingCacheKey, sha256Hex } from "../cache/cache.module";
import { DatabaseModule } from "../db/database.module";
import { DatabaseService } from "../db/database.service";
import { sessions, submissions, users } from "../db/schema";

const pgDialect = new PgDialect();

interface UserRow {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  role: string;
  cefrLevel: string;
  targetBand: string;
  dailyWordGoal: number;
  dailyAiQuota: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface SessionRow {
  id: string;
  userId: string;
  refreshTokenHash: string;
  userAgent: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  lastUsedAt: Date;
}

interface SubmissionRow {
  id: string;
  userId: string;
  promptId: string;
  contentSha256: string;
  gradingMode: string;
  modelUsed: string | null;
  rubricVersion: string;
  promptTemplateVersion: string;
  status: string;
  overallBand: string | null;
  taskScore: string | null;
  coherenceScore: string | null;
  lexicalScore: string | null;
  grammarScore: string | null;
  aiFeedback: unknown;
  createdAt: Date;
}

function sqlColToJsKey(table: unknown, sqlColName: string): string {
  if (table === users) {
    const map: Record<string, string> = {
      id: "id",
      email: "email",
      password_hash: "passwordHash",
      display_name: "displayName",
      role: "role",
      cefr_level: "cefrLevel",
      target_band: "targetBand",
      daily_word_goal: "dailyWordGoal",
      daily_ai_quota: "dailyAiQuota",
      is_active: "isActive",
      created_at: "createdAt",
      updated_at: "updatedAt",
    };
    return map[sqlColName] ?? sqlColName;
  }
  if (table === sessions) {
    const map: Record<string, string> = {
      id: "id",
      user_id: "userId",
      refresh_token_hash: "refreshTokenHash",
      user_agent: "userAgent",
      expires_at: "expiresAt",
      revoked_at: "revokedAt",
      created_at: "createdAt",
      last_used_at: "lastUsedAt",
    };
    return map[sqlColName] ?? sqlColName;
  }
  const subMap: Record<string, string> = {
    id: "id",
    user_id: "userId",
    prompt_id: "promptId",
    content_sha256: "contentSha256",
    grading_mode: "gradingMode",
    model_used: "modelUsed",
    rubric_version: "rubricVersion",
    prompt_template_version: "promptTemplateVersion",
    status: "status",
    overall_band: "overallBand",
    task_score: "taskScore",
    coherence_score: "coherenceScore",
    lexical_score: "lexicalScore",
    grammar_score: "grammarScore",
    ai_feedback: "aiFeedback",
    created_at: "createdAt",
  };
  return subMap[sqlColName] ?? sqlColName;
}

function buildWhereMatcher(table: unknown, whereExpr: unknown): (row: Record<string, unknown>) => boolean {
  if (!whereExpr) return () => true;
  const compiled = pgDialect.sqlToQuery(whereExpr as never);
  // Split top-level " and " predicates produced by Drizzle eq/isNull/isNotNull
  const clauses = compiled.sql
    .replace(/^\((.*)\)$/, "$1")
    .split(/\s+and\s+/i);

  return (row: Record<string, unknown>) => {
    let paramIdx = 0;
    for (const rawClause of clauses) {
      const clause = rawClause.trim().replace(/^\((.*)\)$/, "$1").trim();
      const eqMatch = clause.match(/"([^"]+)"\s*=\s*\$\d+/);
      if (eqMatch) {
        const key = sqlColToJsKey(table, eqMatch[1]!);
        const expected = compiled.params[paramIdx++];
        if (row[key] !== expected) return false;
        continue;
      }
      const isNullMatch = clause.match(/"([^"]+)"\s+is\s+null/i);
      if (isNullMatch) {
        const key = sqlColToJsKey(table, isNullMatch[1]!);
        if (row[key] !== null && row[key] !== undefined) return false;
        continue;
      }
      const isNotNullMatch = clause.match(/"([^"]+)"\s+is\s+not\s+null/i);
      if (isNotNullMatch) {
        const key = sqlColToJsKey(table, isNotNullMatch[1]!);
        if (row[key] === null || row[key] === undefined) return false;
        continue;
      }
    }
    return true;
  };
}

function createInMemoryAuthDb() {
  const userRows: UserRow[] = [];
  const sessionRows: SessionRow[] = [];
  const submissionRows: SubmissionRow[] = [];
  let insertCalledTables: string[] = [];

  const getRowsForTable = (table: unknown): Array<Record<string, unknown>> => {
    if (table === users) return userRows as unknown as Array<Record<string, unknown>>;
    if (table === sessions) return sessionRows as unknown as Array<Record<string, unknown>>;
    if (table === submissions) return submissionRows as unknown as Array<Record<string, unknown>>;
    throw new Error("Unexpected table accessed in test mock");
  };

  const db = {
    execute: async () => [{ exists: true }],
    select: (projection?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        let predicate: (row: Record<string, unknown>) => boolean = () => true;
        let sortDesc = false;
        let maxLimit = Infinity;

        const runSelect = async () => {
          let result = getRowsForTable(table).filter(predicate);
          if (sortDesc) {
            result = [...result].sort((a, b) => {
              const ad = (a["lastUsedAt"] ?? a["createdAt"]) as Date | undefined;
              const bd = (b["lastUsedAt"] ?? b["createdAt"]) as Date | undefined;
              return (bd?.getTime() ?? 0) - (ad?.getTime() ?? 0);
            });
          }
          result = result.slice(0, maxLimit);
          if (!projection) return result;
          return result.map((r) => {
            const out: Record<string, unknown> = {};
            for (const key of Object.keys(projection)) {
              out[key] = r[key];
            }
            return out;
          });
        };

        const chain = {
          where: (expr: unknown) => {
            predicate = buildWhereMatcher(table, expr);
            return chain;
          },
          orderBy: () => {
            sortDesc = true;
            return chain;
          },
          limit: (n: number) => {
            maxLimit = n;
            return runSelect();
          },
          then: (resolve: (val: unknown) => unknown, reject: (err: unknown) => unknown) =>
            runSelect().then(resolve, reject),
        };
        return chain;
      },
    }),
    insert: (table: unknown) => ({
      values: (vals: Record<string, unknown>) => {
        const now = new Date();
        let row: Record<string, unknown>;
        if (table === users) {
          insertCalledTables.push("users");
          row = {
            id: crypto.randomUUID(),
            role: "user",
            cefrLevel: "B1",
            targetBand: "6.5",
            dailyWordGoal: 250,
            dailyAiQuota: 15,
            isActive: true,
            createdAt: now,
            updatedAt: now,
            ...vals,
          };
          userRows.push(row as unknown as UserRow);
        } else if (table === sessions) {
          insertCalledTables.push("sessions");
          row = {
            id: crypto.randomUUID(),
            revokedAt: null,
            createdAt: now,
            lastUsedAt: now,
            userAgent: null,
            ...vals,
          };
          sessionRows.push(row as unknown as SessionRow);
        } else if (table === submissions) {
          insertCalledTables.push("submissions");
          row = {
            id: crypto.randomUUID(),
            createdAt: now,
            ...vals,
          };
          submissionRows.push(row as unknown as SubmissionRow);
        } else {
          insertCalledTables.push("other");
          row = { ...vals };
        }

        return {
          onConflictDoNothing: () => ({ returning: async () => [row] }),
          returning: async (proj?: Record<string, unknown>) => {
            if (!proj) return [row];
            const out: Record<string, unknown> = {};
            for (const key of Object.keys(proj)) out[key] = row[key];
            return [out];
          },
          then: (resolve: (val: unknown) => unknown) => resolve([row]),
        };
      },
    }),
    update: (table: unknown) => ({
      set: (patch: Record<string, unknown>) => ({
        where: async (expr: unknown) => {
          const matcher = buildWhereMatcher(table, expr);
          for (const row of getRowsForTable(table)) {
            if (matcher(row)) {
              Object.assign(row, patch);
            }
          }
          return [];
        },
      }),
    }),
  };

  return {
    userRows,
    sessionRows,
    submissionRows,
    getInsertTables: () => insertCalledTables,
    resetInsertTables: () => {
      insertCalledTables = [];
    },
    fakeDbService: {
      isConfigured: true,
      ping: async () => ({ ok: true, latencyMs: 1 }),
      db,
    },
  };
}

function extractCookieValue(setCookieHeaders: string[] | string | undefined, name: string): string {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  for (const header of list) {
    const match = header.match(new RegExp(`^${name}=([^;]+)`));
    if (match?.[1]) return decodeURIComponent(match[1]);
  }
  return "";
}

describe("NestJS JWT + Refresh Token + Session Revocation & Cache Reuse", () => {
  async function createAuthApp() {
    process.env.JWT_SECRET = "test-jwt-secret-must-be-at-least-32-chars-long";
    process.env.NODE_ENV = "test";
    const mem = createInMemoryAuthDb();

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuthModule, CacheModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(mem.fakeDbService)
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.use(traceRequest);
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    return { app, mem, cacheService: moduleRef.get(CacheService) };
  }

  it("isolates ten concurrent Google logins and checks session storage once", async () => {
    const { app, mem } = await createAuthApp();
    try {
      const auth = app.get(AuthService);
      const check = vi.spyOn(mem.fakeDbService.db, "execute");
      const profiles = Array.from({ length: 10 }, (_, i) => ({
        sub: String(i),
        email: `user${i}@example.invalid`,
      }));
      const pairs = await Promise.all(profiles.map((profile) => auth.loginGoogle(profile)));
      expect(check).toHaveBeenCalledTimes(1);
      expect(new Set(pairs.map((p) => p.sessionId)).size).toBe(10);
      expect(new Set(pairs.map((p) => p.refreshToken)).size).toBe(10);
      for (const [i, pair] of pairs.entries()) {
        const payload = await auth.verifyToken(pair.accessToken);
        expect(payload?.email).toBe(profiles[i]!.email);
        expect(mem.sessionRows.find((s) => s.id === pair.sessionId)?.userId).toBe(payload?.id);
      }
    } finally {
      await app.close();
    }
  });

  it("checks Google state and issues a local session for a verified profile", async () => {
    const { app, mem } = await createAuthApp();
    try {
      vi.stubEnv("GOOGLE_CLIENT_ID", "test");
      vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-secret");
      vi.stubEnv("GOOGLE_REDIRECT_URI", "http://localhost:5173/api/auth/google/callback");
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(Response.json({access_token:"token"}))
        .mockResolvedValueOnce(Response.json({sub:"abc",email:"user@example.com",email_verified:true}));
      vi.stubGlobal("fetch", fetchMock);
      const server = request(app.getHttpServer());
      const flow = crypto.randomUUID();
      const start = await server.get("/api/auth/google").query({flow}).expect(302);
      expect(start.headers["server-timing"]).toContain("oauth_url");
      const url = new URL(start.headers.location);
      expect(url.searchParams.has("flow")).toBe(false);
      expect(url.hostname).toBe("accounts.google.com");
      expect(url.searchParams.has("client_secret")).toBe(false);
      const cookie = start.headers["set-cookie"][0].split(";")[0];
      const callback = (state: string) => server.get("/api/auth/google/callback")
        .set("Cookie", cookie).query({state,code:"test"});
      await callback("wrong").expect(302).expect("Location", "/auth?googleError=1");
      expect(fetchMock).not.toHaveBeenCalled();
      const done = await callback(url.searchParams.get("state")!).expect(302).expect("Location", "/dashboard");
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(done.headers["server-timing"]).toContain("session_insert");
      expect(done.headers["x-request-id"]).not.toBe(start.headers["x-request-id"]);
      expect(extractCookieValue(done.headers["set-cookie"], "margin_refresh")).toBeTruthy();
      const auth = app.get(AuthService);
      await auth.loginGoogle({sub:"abc",email:"user@example.com"});
      await expect(auth.loginGoogle({sub:"different",email:"user@example.com"})).rejects.toThrow();
      expect(mem.getInsertTables().filter(table=>table==="users")).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      await app.close();
    }
  });

  it("keeps the refresh cookie on a transient failure but clears invalid credentials", async () => {
    const { app } = await createAuthApp();
    try {
      const auth = app.get(AuthService);
      const refresh = vi.spyOn(auth, "refreshSession").mockRejectedValueOnce(new Error("timeout"));
      const me = () => request(app.getHttpServer()).get("/api/auth/me").set("Cookie", "margin_refresh=invalid");
      const unavailable = await me().expect(503);
      expect(unavailable.headers["set-cookie"]).toBeUndefined();
      refresh.mockRestore();
      const invalid = await me().expect(200);
      expect(invalid.body.user).toBeNull();
      expect(invalid.headers["set-cookie"]).toEqual(expect.arrayContaining([expect.stringMatching(/^margin_refresh=;/)]));
    } finally {
      await app.close();
    }
  });

  it("exposes NestJS authentication configuration", async () => {
    const { app } = await createAuthApp();
    try {
      const res = await request(app.getHttpServer()).get("/api/auth/config").expect(200);
      expect(res.body).toEqual({
        authMode: "nestjs_jwt_refresh",
        databaseConfigured: true,
        googleEnabled: expect.any(Boolean),
      });
    } finally {
      await app.close();
    }
  });

  it("registers with bcrypt password hash, stores SHA-256 refresh hash only, rotates on /refresh, and detects reuse", async () => {
    const { app, mem } = await createAuthApp();
    try {
      const regRes = await request(app.getHttpServer())
        .post("/api/auth/register")
        .set("User-Agent", "VitestAgent/1.0")
        .send({
          email: "learner@example.com",
          password: "StrongPassword123!",
          displayName: "Lan Anh",
          cefrLevel: "B2",
          targetBand: 7.5,
        })
        .expect(201);

      expect(regRes.body.user.email).toBe("learner@example.com");
      expect(regRes.body.user.passwordHash).toBeUndefined();

      // Password must be hashed with bcrypt ($2b$ / $2a$), never plaintext
      expect(mem.userRows).toHaveLength(1);
      expect(mem.userRows[0]!.passwordHash).toMatch(/^\$2[aby]\$/);
      expect(mem.userRows[0]!.passwordHash).not.toContain("StrongPassword123!");

      const accessToken1 = extractCookieValue(regRes.headers["set-cookie"], "margin_token");
      const refreshToken1 = extractCookieValue(regRes.headers["set-cookie"], "margin_refresh");
      expect(accessToken1.length).toBeGreaterThan(20);
      expect(refreshToken1.length).toBe(96);

      // DB must store only SHA-256 hash of refresh token, never the raw token
      expect(mem.sessionRows).toHaveLength(1);
      expect(mem.sessionRows[0]!.refreshTokenHash).toBe(sha256Hex(refreshToken1));
      expect(mem.sessionRows[0]!.refreshTokenHash).not.toBe(refreshToken1);

      // Rotate refresh token via /api/auth/refresh
      const refreshRes = await request(app.getHttpServer())
        .post("/api/auth/refresh")
        .set("Cookie", [`margin_refresh=${refreshToken1}`])
        .expect(200);

      expect(refreshRes.body.user.email).toBe("learner@example.com");
      const accessToken2 = extractCookieValue(refreshRes.headers["set-cookie"], "margin_token");
      const refreshToken2 = extractCookieValue(refreshRes.headers["set-cookie"], "margin_refresh");
      expect(refreshToken2).not.toBe(refreshToken1);
      expect(accessToken2.length).toBeGreaterThan(20);
      expect(mem.sessionRows[0]!.refreshTokenHash).toBe(sha256Hex(refreshToken2));

      // Re-using the old rotated refreshToken1 must fail with 401
      await request(app.getHttpServer())
        .post("/api/auth/refresh")
        .set("Cookie", [`margin_refresh=${refreshToken1}`])
        .expect(401);

      // Logout revokes refreshToken2 in DB
      await request(app.getHttpServer())
        .post("/api/auth/logout")
        .set("Cookie", [`margin_refresh=${refreshToken2}`])
        .expect(200);
      expect(mem.sessionRows[0]!.revokedAt).toBeInstanceOf(Date);

      // Login again twice to test reuse-detection across multiple active sessions
      const loginA = await request(app.getHttpServer())
        .post("/api/auth/login")
        .set("User-Agent", "DeviceA")
        .send({ email: "learner@example.com", password: "StrongPassword123!" })
        .expect(200);
      const loginB = await request(app.getHttpServer())
        .post("/api/auth/login")
        .set("User-Agent", "DeviceB")
        .send({ email: "learner@example.com", password: "StrongPassword123!" })
        .expect(200);

      const refreshA = extractCookieValue(loginA.headers["set-cookie"], "margin_refresh");
      const refreshB = extractCookieValue(loginB.headers["set-cookie"], "margin_refresh");

      // Revoke A via logout, then attempt to replay revoked refreshA -> must revoke B too (reuse detection)
      await request(app.getHttpServer())
        .post("/api/auth/logout")
        .set("Cookie", [`margin_refresh=${refreshA}`])
        .expect(200);

      await request(app.getHttpServer())
        .post("/api/auth/refresh")
        .set("Cookie", [`margin_refresh=${refreshA}`])
        .expect(401);

      // Device B's session is now also revoked for safety
      await request(app.getHttpServer())
        .post("/api/auth/refresh")
        .set("Cookie", [`margin_refresh=${refreshB}`])
        .expect(401);
    } finally {
      await app.close();
    }
  });

  // Multiple real bcrypt operations can exceed the default 5s on shared runners.
  it("supports session listing, per-session ownership revocation, logout-all, and change-password", { timeout: 15000 }, async () => {
    const { app, mem } = await createAuthApp();
    try {
      const regAlice = await request(app.getHttpServer())
        .post("/api/auth/register")
        .set("User-Agent", "AliceBrowser1")
        .send({
          email: "alice@example.com",
          password: "PasswordAlice1!",
          displayName: "Alice",
        })
        .expect(201);
      const aliceToken1 = extractCookieValue(regAlice.headers["set-cookie"], "margin_token");

      await request(app.getHttpServer())
        .post("/api/auth/login")
        .set("User-Agent", "AliceBrowser2")
        .send({ email: "alice@example.com", password: "PasswordAlice1!" })
        .expect(200);

      const regBob = await request(app.getHttpServer())
        .post("/api/auth/register")
        .set("User-Agent", "BobBrowser1")
        .send({
          email: "bob@example.com",
          password: "PasswordBob1!",
          displayName: "Bob",
        })
        .expect(201);
      const bobToken = extractCookieValue(regBob.headers["set-cookie"], "margin_token");

      // Alice lists 2 active sessions
      const listRes = await request(app.getHttpServer())
        .get("/api/auth/sessions")
        .set("Cookie", [`margin_token=${aliceToken1}`])
        .expect(200);
      expect(listRes.body.items).toHaveLength(2);
      const aliceSessionIdToDelete = listRes.body.items[0].id as string;

      // Bob cannot revoke Alice's session (403 Forbidden)
      await request(app.getHttpServer())
        .delete(`/api/auth/sessions/${aliceSessionIdToDelete}`)
        .set("Cookie", [`margin_token=${bobToken}`])
        .expect(403);

      // Alice revokes one of her own sessions
      await request(app.getHttpServer())
        .delete(`/api/auth/sessions/${aliceSessionIdToDelete}`)
        .set("Cookie", [`margin_token=${aliceToken1}`])
        .expect(200);

      const listAfterDelete = await request(app.getHttpServer())
        .get("/api/auth/sessions")
        .set("Cookie", [`margin_token=${aliceToken1}`])
        .expect(200);
      expect(listAfterDelete.body.items).toHaveLength(1);

      // Alice changes password -> old password fails, old sessions revoked, fresh session issued
      const chgRes = await request(app.getHttpServer())
        .post("/api/auth/change-password")
        .set("Cookie", [`margin_token=${aliceToken1}`])
        .send({
          currentPassword: "PasswordAlice1!",
          newPassword: "NewPasswordAlice99!",
        })
        .expect(200);
      expect(chgRes.body.ok).toBe(true);

      const aliceNewToken = extractCookieValue(chgRes.headers["set-cookie"], "margin_token");
      const aliceNewSessions = await request(app.getHttpServer())
        .get("/api/auth/sessions")
        .set("Cookie", [`margin_token=${aliceNewToken}`])
        .expect(200);
      expect(aliceNewSessions.body.items).toHaveLength(1);

      await request(app.getHttpServer())
        .post("/api/auth/login")
        .send({ email: "alice@example.com", password: "PasswordAlice1!" })
        .expect(401);

      await request(app.getHttpServer())
        .post("/api/auth/login")
        .send({ email: "alice@example.com", password: "NewPasswordAlice99!" })
        .expect(200);

      // logout-all clears remaining active sessions for Alice
      await request(app.getHttpServer())
        .post("/api/auth/logout-all")
        .set("Cookie", [`margin_token=${aliceNewToken}`])
        .expect(200);

      const aliceActive = mem.sessionRows.filter(
        (s) => s.userId === regAlice.body.user.id && s.revokedAt === null,
      );
      expect(aliceActive).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it("reuses completed submissions for cache lookup without writing duplicate rows to grading_cache", async () => {
    const { app, mem, cacheService } = await createAuthApp();
    try {
      const userId = crypto.randomUUID();
      const contentSha256 = sha256Hex("Same essay content here");
      const cacheKey = computeGradingCacheKey({
        userId,
        promptId: "t2-edu-01",
        promptVersion: 1,
        cefrLevel: "B2",
        mode: "quick",
        rubricVersion: "v1",
        promptTemplateVersion: "v1",
        model: "auto",
        contentSha256,
      });

      // Seed one completed submission row
      mem.submissionRows.push({
        id: crypto.randomUUID(),
        userId,
        promptId: "t2-edu-01",
        contentSha256,
        gradingMode: "quick",
        modelUsed: "gemini-2.5-flash-lite",
        rubricVersion: "v1",
        promptTemplateVersion: "v1",
        status: "completed",
        overallBand: "7.0",
        taskScore: "7.0",
        coherenceScore: "7.0",
        lexicalScore: "7.0",
        grammarScore: "7.0",
        aiFeedback: { summary: "Solid essay" },
        createdAt: new Date(),
      });

      mem.resetInsertTables();

      // Lookup hits `submissions` and warms in-memory LRU cache without touching `grading_cache`
      const dbHit = await cacheService.getGradingCache(cacheKey, userId, {
        promptId: "t2-edu-01",
        contentSha256,
        gradingMode: "quick",
        rubricVersion: "v1",
        promptTemplateVersion: "v1",
      });
      expect(dbHit).not.toBeNull();
      expect(dbHit!.overallBand).toBe("7.0");
      expect(dbHit!.existingSubmission?.id).toBe(mem.submissionRows[0]!.id);

      // setGradingCache writes ONLY to in-memory LRU (0 DB inserts into grading_cache)
      await cacheService.setGradingCache(dbHit!);
      expect(mem.getInsertTables()).toHaveLength(0);

      // Second read comes from memory even without DB lookup args
      const memHit = await cacheService.getGradingCache(cacheKey, userId);
      expect(memHit).not.toBeNull();
      expect(memHit!.model).toBe("gemini-2.5-flash-lite");
    } finally {
      await app.close();
    }
  });
});
