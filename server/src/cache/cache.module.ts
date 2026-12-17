import crypto from "node:crypto";
import { Global, Injectable, Module } from "@nestjs/common";
import { and, eq, sql } from "drizzle-orm";
import { loadConfig } from "../config/env";
import { DatabaseService } from "../db/database.service";
import { explanationCache, gradingCache } from "../db/schema";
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

@Injectable()
export class CacheService {
  constructor(private readonly dbService: DatabaseService) {}

  async getGradingCache(cacheKey: string, userId: string) {
    const [hit] = await this.dbService.db
      .select()
      .from(gradingCache)
      .where(and(eq(gradingCache.cacheKey, cacheKey), eq(gradingCache.userId, userId)))
      .limit(1);

    if (!hit) return null;

    // Best-effort hit counter update
    await this.dbService.db
      .update(gradingCache)
      .set({
        hitCount: sql`${gradingCache.hitCount} + 1`,
        lastHitAt: new Date(),
      })
      .where(eq(gradingCache.cacheKey, cacheKey));

    return hit;
  }

  async setGradingCache(entry: {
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
  }) {
    await this.dbService.db
      .insert(gradingCache)
      .values(entry)
      .onConflictDoUpdate({
        target: gradingCache.cacheKey,
        set: {
          overallBand: entry.overallBand,
          taskScore: entry.taskScore,
          coherenceScore: entry.coherenceScore,
          lexicalScore: entry.lexicalScore,
          grammarScore: entry.grammarScore,
          aiFeedback: entry.aiFeedback,
          lastHitAt: new Date(),
        },
      });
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
