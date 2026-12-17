import { Injectable } from "@nestjs/common";

export type TelemetryOutcome = "success" | "cache_hit" | "deduplicated" | "error";

export interface TelemetryEventRecord {
  timestamp: string;
  operation: string;
  model: string;
  outcome: TelemetryOutcome;
  errorCode?: string;
  promptPrepMs: number;
  providerCallMs: number;
  responseParseMs: number;
  totalLatencyMs: number;
  promptTokenCount: number;
  candidatesTokenCount: number;
  totalTokenCount: number;
  thoughtsTokenCount: number;
}

export interface TelemetrySummary {
  totalAiCalls: number;
  successfulAiCalls: number;
  cacheHits: number;
  deduplicatedRequests: number;
  invalidJsonErrors: number;
  timeoutErrors: number;
  otherErrors: number;
  successRate: number;
  invalidJsonRate: number;
  timeoutRate: number;
  cacheHitRate: number;
  tokensConsumed: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
    thoughtsTokenCount: number;
  };
  avgLatencyMs: number;
  recentEvents: TelemetryEventRecord[];
}

const MAX_RECENT_EVENTS = 25;

@Injectable()
export class AiTelemetryService {
  private totalAiCalls = 0;
  private successfulAiCalls = 0;
  private cacheHits = 0;
  private deduplicatedRequests = 0;
  private invalidJsonErrors = 0;
  private timeoutErrors = 0;
  private otherErrors = 0;

  private promptTokenCount = 0;
  private candidatesTokenCount = 0;
  private totalTokenCount = 0;
  private thoughtsTokenCount = 0;
  private latencySumMs = 0;

  private readonly recentEvents: TelemetryEventRecord[] = [];

  recordAiSuccess(input: {
    operation: string;
    model: string;
    promptPrepMs: number;
    providerCallMs: number;
    responseParseMs: number;
    totalLatencyMs: number;
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
    thoughtsTokenCount: number;
  }) {
    this.totalAiCalls++;
    this.successfulAiCalls++;
    this.promptTokenCount += input.promptTokenCount;
    this.candidatesTokenCount += input.candidatesTokenCount;
    this.totalTokenCount += input.totalTokenCount;
    this.thoughtsTokenCount += input.thoughtsTokenCount;
    this.latencySumMs += input.totalLatencyMs;

    this.pushEvent({
      timestamp: new Date().toISOString(),
      operation: input.operation,
      model: input.model,
      outcome: "success",
      promptPrepMs: input.promptPrepMs,
      providerCallMs: input.providerCallMs,
      responseParseMs: input.responseParseMs,
      totalLatencyMs: input.totalLatencyMs,
      promptTokenCount: input.promptTokenCount,
      candidatesTokenCount: input.candidatesTokenCount,
      totalTokenCount: input.totalTokenCount,
      thoughtsTokenCount: input.thoughtsTokenCount,
    });
  }

  recordAiError(input: {
    operation: string;
    model: string;
    errorCode: string;
    promptPrepMs: number;
    providerCallMs: number;
    responseParseMs: number;
    totalLatencyMs: number;
  }) {
    this.totalAiCalls++;
    if (input.errorCode === "INVALID_JSON" || input.errorCode === "INVALID_SCHEMA") {
      this.invalidJsonErrors++;
    } else if (input.errorCode === "TIMEOUT") {
      this.timeoutErrors++;
    } else {
      this.otherErrors++;
    }

    this.pushEvent({
      timestamp: new Date().toISOString(),
      operation: input.operation,
      model: input.model,
      outcome: "error",
      errorCode: input.errorCode,
      promptPrepMs: input.promptPrepMs,
      providerCallMs: input.providerCallMs,
      responseParseMs: input.responseParseMs,
      totalLatencyMs: input.totalLatencyMs,
      promptTokenCount: 0,
      candidatesTokenCount: 0,
      totalTokenCount: 0,
      thoughtsTokenCount: 0,
    });
  }

  recordCacheHit(input: { operation: string; model: string; totalLatencyMs: number }) {
    this.cacheHits++;
    this.pushEvent({
      timestamp: new Date().toISOString(),
      operation: input.operation,
      model: input.model,
      outcome: "cache_hit",
      promptPrepMs: 0,
      providerCallMs: 0,
      responseParseMs: 0,
      totalLatencyMs: input.totalLatencyMs,
      promptTokenCount: 0,
      candidatesTokenCount: 0,
      totalTokenCount: 0,
      thoughtsTokenCount: 0,
    });
  }

  recordDeduplicated(input: { operation: string; model: string; totalLatencyMs: number }) {
    this.deduplicatedRequests++;
    this.pushEvent({
      timestamp: new Date().toISOString(),
      operation: input.operation,
      model: input.model,
      outcome: "deduplicated",
      promptPrepMs: 0,
      providerCallMs: 0,
      responseParseMs: 0,
      totalLatencyMs: input.totalLatencyMs,
      promptTokenCount: 0,
      candidatesTokenCount: 0,
      totalTokenCount: 0,
      thoughtsTokenCount: 0,
    });
  }

  private pushEvent(event: TelemetryEventRecord) {
    this.recentEvents.unshift(event);
    if (this.recentEvents.length > MAX_RECENT_EVENTS) {
      this.recentEvents.length = MAX_RECENT_EVENTS;
    }
  }

  getSummary(): TelemetrySummary {
    const totalGradingRequests =
      this.totalAiCalls + this.cacheHits + this.deduplicatedRequests;
    const pct = (num: number, den: number) =>
      den > 0 ? Number(((num / den) * 100).toFixed(1)) : 0;

    return {
      totalAiCalls: this.totalAiCalls,
      successfulAiCalls: this.successfulAiCalls,
      cacheHits: this.cacheHits,
      deduplicatedRequests: this.deduplicatedRequests,
      invalidJsonErrors: this.invalidJsonErrors,
      timeoutErrors: this.timeoutErrors,
      otherErrors: this.otherErrors,
      successRate: pct(this.successfulAiCalls, this.totalAiCalls),
      invalidJsonRate: pct(this.invalidJsonErrors, this.totalAiCalls),
      timeoutRate: pct(this.timeoutErrors, this.totalAiCalls),
      cacheHitRate: pct(this.cacheHits, totalGradingRequests),
      tokensConsumed: {
        promptTokenCount: this.promptTokenCount,
        candidatesTokenCount: this.candidatesTokenCount,
        totalTokenCount: this.totalTokenCount,
        thoughtsTokenCount: this.thoughtsTokenCount,
      },
      avgLatencyMs:
        this.successfulAiCalls > 0
          ? Math.round(this.latencySumMs / this.successfulAiCalls)
          : 0,
      recentEvents: [...this.recentEvents],
    };
  }

  reset() {
    this.totalAiCalls = 0;
    this.successfulAiCalls = 0;
    this.cacheHits = 0;
    this.deduplicatedRequests = 0;
    this.invalidJsonErrors = 0;
    this.timeoutErrors = 0;
    this.otherErrors = 0;
    this.promptTokenCount = 0;
    this.candidatesTokenCount = 0;
    this.totalTokenCount = 0;
    this.thoughtsTokenCount = 0;
    this.latencySumMs = 0;
    this.recentEvents.length = 0;
  }
}
