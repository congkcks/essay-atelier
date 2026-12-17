import type { VerifiedErrorItem } from "../grading/highlight.util";
import type { LocalAnalysisResult } from "../writing/local-analyzer";

export interface CachedStage1Grade {
  cacheKey: string;
  topicId: string;
  model: string;
  rubricVersion: string;
  promptTemplateVersion: string;
  overallBand: number;
  scores: {
    tr: number;
    cc: number;
    lr: number;
    gra: number;
  };
  comments: {
    tr: string;
    cc: string;
    lr: string;
    gra: string;
  };
  summary: string;
  errors: VerifiedErrorItem[];
  tips: string[];
  localAnalysis: LocalAnalysisResult;
  finishReason: string;
  usage: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
    thoughtsTokenCount: number;
    cachedContentTokenCount: number;
  };
  createdAt: string;
}

export interface GradingCacheStats {
  backend: "memory_lru" | "postgres";
  size: number;
  maxItems: number;
  ttlMs: number;
  hits: number;
  misses: number;
}

/**
 * Storage-agnostic grading result cache interface.
 * Stage 1 uses InMemoryLruGradingCache; later stages can swap in PostgreSQL without changing GradingService.
 */
export interface IGradingResultCache {
  get(key: string): Promise<CachedStage1Grade | null>;
  set(key: string, value: CachedStage1Grade): Promise<void>;
  stats(): GradingCacheStats;
  clear(): Promise<void>;
}

interface LruEntry {
  value: CachedStage1Grade;
  expiresAt: number;
}

export class InMemoryLruGradingCache implements IGradingResultCache {
  private readonly store = new Map<string, LruEntry>();
  private hits = 0;
  private misses = 0;

  constructor(
    private readonly maxItems: number,
    private readonly ttlMs: number,
  ) {}

  async get(key: string): Promise<CachedStage1Grade | null> {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }

    if (Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      this.misses++;
      return null;
    }

    // Refresh recency (move to tail of Map)
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits++;
    return entry.value;
  }

  async set(key: string, value: CachedStage1Grade): Promise<void> {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxItems) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs,
    });
  }

  stats(): GradingCacheStats {
    const now = Date.now();
    for (const [key, entry] of this.store.entries()) {
      if (now >= entry.expiresAt) {
        this.store.delete(key);
      }
    }
    return {
      backend: "memory_lru",
      size: this.store.size,
      maxItems: this.maxItems,
      ttlMs: this.ttlMs,
      hits: this.hits,
      misses: this.misses,
    };
  }

  async clear(): Promise<void> {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }
}
