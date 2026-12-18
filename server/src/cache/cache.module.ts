import crypto from "node:crypto";
import { Global, Injectable, Module } from "@nestjs/common";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { loadConfig } from "../config/env";
import { DatabaseService } from "../db/database.service";
import { explanationCache, submissions } from "../db/schema";
import {
  InMemoryLruGradingCache,
  type IGradingResultCache,
} from "./grading-cache.interface";

export const GRADING_RESULT_CACHE = Symbol("GRADING_RESULT_CACHE");

/**
 * Normalizes line endings and outer whitespace ONLY.
 * Never lowercases or strips punctuation so capitalization/punctuation errors remain distinct.
 */
export function normalizeContentForHash(content: string): string {
  return content.replace(/\r\n?/g, "\n").trim();
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function computeGradingCacheKey(params: {
  userId: string;
  promptId: string;
  promptVersion: number;
  cefrLevel: string;
  mode: string;
  rubricVersion: string;
  promptTemplateVersion: string;
  model: string;
  contentSha256: string;
}): string {
  return sha256Hex(
    [
      params.userId,
      params.promptId,
      String(params.promptVersion),
      params.cefrLevel,
      params.mode,
      params.rubricVersion,
      params.promptTemplateVersion,
      params.model,
      params.contentSha256,
    ].join("|"),
  );
}

export interface GradingCacheRecord {
  cacheKey: string;
  userId: string;
  promptId: string;
  contentSha256: string;
  gradingMode: string;
  model: string;
  rubricVersion: string;
  promptTemplateVersion: string;
  overallBand: string;
  taskScore: string;
  coherenceScore: string;
  lexicalScore: string;
  grammarScore: string;
  aiFeedback: unknown;
  existingSubmission?: typeof submissions.$inferSelect;
}

@Injectable()
export class CacheService {
  private readonly memoryCache = new Map<string, { expiresAt: number; value: GradingCacheRecord }>();
  private readonly userCefrCache = new Map<string, { expiresAt: number; cefrLevel: string }>();

  constructor(private readonly dbService: DatabaseService) {}

  getCachedUserCefr(userId: string): string | null {
    const entry = this.userCefrCache.get(userId);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.userCefrCache.delete(userId);
      return null;
    }
    return entry.cefrLevel;
  }

  setCachedUserCefr(userId: string, cefrLevel: string) {
    if (this.userCefrCache.size >= 500) {
      const oldest = this.userCefrCache.keys().next().value;
      if (oldest) this.userCefrCache.delete(oldest);
    }
    this.userCefrCache.set(userId, {
      expiresAt: Date.now() + 300_000,
      cefrLevel,
    });
  }

  /**
   * L1 Cache: strictly user-isolated in-memory LRU with bounded size & TTL.
   * Returns null on miss or expired entry; promotes hit to MRU.
   */
  getL1Cache(cacheKey: string, userId: string): GradingCacheRecord | null {
    const memHit = this.memoryCache.get(cacheKey);
    if (!memHit) return null;
    if (memHit.expiresAt > Date.now() && memHit.value.userId === userId) {
      this.memoryCache.delete(cacheKey);
      this.memoryCache.set(cacheKey, memHit);
      return memHit.value;
    }
    if (memHit.expiresAt <= Date.now()) {
      this.memoryCache.delete(cacheKey);
    }
    return null;
  }

  /**
   * L2 Cache: queries persisted completed rows in PostgreSQL `public.submissions`.
   * Warms L1 Cache on hit so subsequent requests require 0 DB queries.
   */
  async getL2SubmissionCache(
    cacheKey: string,
    userId: string,
    lookup: {
      promptId: string;
      contentSha256: string;
      gradingMode: string;
      rubricVersion: string;
      promptTemplateVersion: string;
    },
  ): Promise<GradingCacheRecord | null> {
    if (!this.dbService.isConfigured) return null;

    const [sub] = await this.dbService.db
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.userId, userId),
          eq(submissions.promptId, lookup.promptId),
          eq(submissions.contentSha256, lookup.contentSha256),
          eq(submissions.gradingMode, lookup.gradingMode),
          eq(submissions.rubricVersion, lookup.rubricVersion),
          eq(submissions.promptTemplateVersion, lookup.promptTemplateVersion),
          eq(submissions.status, "completed"),
          isNotNull(submissions.aiFeedback),
        ),
      )
      .orderBy(desc(submissions.createdAt))
      .limit(1);

    if (!sub) return null;

    const record: GradingCacheRecord = {
      cacheKey,
      userId,
      promptId: sub.promptId,
      contentSha256: sub.contentSha256,
      gradingMode: sub.gradingMode,
      model: sub.modelUsed ?? "auto",
      rubricVersion: sub.rubricVersion,
      promptTemplateVersion: sub.promptTemplateVersion,
      overallBand: sub.overallBand ?? "0.0",
      taskScore: sub.taskScore ?? "0.0",
      coherenceScore: sub.coherenceScore ?? "0.0",
      lexicalScore: sub.lexicalScore ?? "0.0",
      grammarScore: sub.grammarScore ?? "0.0",
      aiFeedback: sub.aiFeedback,
      existingSubmission: sub,
    };
    this.setMemoryEntry(cacheKey, record);
    return record;
  }

  async getGradingCache(
    cacheKey: string,
    userId: string,
    lookup?: {
      promptId: string;
      contentSha256: string;
      gradingMode: string;
      rubricVersion: string;
      promptTemplateVersion: string;
    },
  ): Promise<GradingCacheRecord | null> {
    const l1 = this.getL1Cache(cacheKey, userId);
    if (l1) return l1;
    if (!lookup) return null;
    return this.getL2SubmissionCache(cacheKey, userId, lookup);
  }

  private setMemoryEntry(cacheKey: string, value: GradingCacheRecord) {
    const cfg = loadConfig();
    if (this.memoryCache.size >= cfg.gradingCacheMaxItems) {
      const oldest = this.memoryCache.keys().next().value;
      if (oldest) this.memoryCache.delete(oldest);
    }
    this.memoryCache.set(cacheKey, {
      expiresAt: Date.now() + cfg.gradingCacheTtlMs,
      value,
    });
  }

  async setGradingCache(entry: GradingCacheRecord) {
    // Store in in-memory LRU cache only; persistent source of truth lives in `submissions`
    this.setMemoryEntry(entry.cacheKey, entry);
  }

  async getExplanationCache(cacheKey: string) {
    const [hit] = await this.dbService.db
      .select()
      .from(explanationCache)
      .where(eq(explanationCache.cacheKey, cacheKey))
      .limit(1);
    if (!hit) return null;

    await this.dbService.db
      .update(explanationCache)
      .set({ hitCount: sql`${explanationCache.hitCount} + 1` })
      .where(eq(explanationCache.cacheKey, cacheKey));

    return hit;
  }

  async setExplanationCache(entry: {
    cacheKey: string;
    errorCode: string;
    originalSpan: string;
    correction: string;
    explanationVi: string;
    source: "dataset" | "ai" | "rule";
  }) {
    await this.dbService.db.insert(explanationCache).values(entry).onConflictDoNothing();
  }
}

@Global()
@Module({
  providers: [
    CacheService,
    {
      provide: GRADING_RESULT_CACHE,
      useFactory: (): IGradingResultCache => {
        const cfg = loadConfig();
        return new InMemoryLruGradingCache(cfg.gradingCacheMaxItems, cfg.gradingCacheTtlMs);
      },
    },
  ],
  exports: [CacheService, GRADING_RESULT_CACHE],
})
export class CacheModule {}
