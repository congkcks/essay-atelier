import crypto from "node:crypto";
import {
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from "@nestjs/common";
import { z } from "zod";
import { AiTelemetryService } from "../ai-provider/ai-telemetry.service";
import { ShopAiKeyGeminiService } from "../ai-provider/shopaikey-gemini.service";
import { ShopAiKeyError } from "../ai-provider/shopaikey-gemini.types";
import { mapShopAiKeyErrorToHttpException } from "../ai-provider/shopaikey-http-error.util";
import { loadConfig } from "../config/env";
import { DatabaseService } from "../db/database.service";
import { QuotaService } from "../quota/quota.module";
import { WritingService } from "../writing/writing.module";

const grammarCheckSchema = z.object({
  correctedText: z.string().min(1).max(5000),
  summaryVi: z.string().min(1).max(400),
  issues: z
    .array(
      z.object({
        type: z.enum(["grammar", "spelling", "punctuation", "style"]),
        original: z.string().min(1).max(220),
        correction: z.string().min(1).max(240),
        explanationVi: z.string().min(1).max(280),
      }),
    )
    .max(10),
});

const paraphraseSchema = z.object({
  paraphrased: z.string().min(1).max(2000),
  alternatives: z.array(z.string().min(1).max(1200)).max(3),
  keyChangesVi: z.string().min(1).max(320),
});

const vocabularySchema = z.object({
  overallNoteVi: z.string().min(1).max(320),
  upgrades: z
    .array(
      z.object({
        original: z.string().min(1).max(120),
        suggested: z.string().min(1).max(160),
        partOfSpeech: z.string().max(40).optional().default("phrase"),
        explanationVi: z.string().min(1).max(260),
      }),
    )
    .max(8),
});

const sentenceSchema = z.object({
  improved: z.string().min(1).max(1500),
  explanationVi: z.string().min(1).max(320),
  grammarPoints: z.array(z.string().max(180)).max(4),
});

const outlineSchema = z.object({
  thesis: z.string().min(1).max(400),
  paragraphs: z
    .array(
      z.object({
        heading: z.string().min(1).max(120),
        mainIdea: z.string().min(1).max(300),
        supportingPoints: z.array(z.string().max(240)).max(4),
      }),
    )
    .max(5),
  keyVocabulary: z.array(z.string().max(80)).max(8),
});

interface CachedToolEntry<T> {
  expiresAt: number;
  model: string;
  data: T;
}

@Injectable()
export class WritingToolsService {
  private readonly logger = new Logger(WritingToolsService.name);
  private readonly cache = new Map<string, CachedToolEntry<unknown>>();
  private readonly maxCacheItems = 150;
  private readonly cacheTtlMs = 30 * 60 * 1000;

  constructor(
    private readonly gemini: ShopAiKeyGeminiService,
    private readonly telemetry: AiTelemetryService,
    private readonly writingService: WritingService,
    private readonly dbService: DatabaseService,
    @Optional() private readonly quotaService?: QuotaService,
  ) {}

  private assertProductionAuthIfNeeded(userId?: string) {
    const cfg = loadConfig();
    if (cfg.nodeEnv === "production" && !userId) {
      throw new UnauthorizedException("Vui lòng đăng nhập để sử dụng công cụ AI.");
    }
  }

  private getCached<T>(key: string): CachedToolEntry<T> | null {
    const hit = this.cache.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return null;
    }
    this.cache.delete(key);
    this.cache.set(key, hit);
    return hit as CachedToolEntry<T>;
  }

  private setCached<T>(key: string, model: string, data: T) {
    if (this.cache.size >= this.maxCacheItems) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
    this.cache.set(key, {
      expiresAt: Date.now() + this.cacheTtlMs,
      model,
      data,
    });
  }

  private makeKey(op: string, text: string, extra = ""): string {
    return crypto
      .createHash("sha256")
      .update(`${op}|${extra}|${text.trim().replace(/\s+/g, " ")}`)
      .digest("hex");
  }

  private async runCachedJsonTool<T>(params: {
    operation: string;
    cacheKey: string;
    systemInstruction: string;
    userPrompt: string;
    schema: z.ZodType<T>;
    maxOutputTokens: number;
    userId?: string;
  }) {
    this.assertProductionAuthIfNeeded(params.userId);
    const start = Date.now();

    const cached = this.getCached<T>(params.cacheKey);
    if (cached) {
      this.telemetry.recordCacheHit({
        operation: params.operation,
        model: cached.model,
        totalLatencyMs: Date.now() - start,
      });
      return {
        source: "cache" as const,
        cacheHit: true,
        model: cached.model,
        latencyMs: Date.now() - start,
        usage: {
          promptTokenCount: 0,
          candidatesTokenCount: 0,
          totalTokenCount: 0,
          thoughtsTokenCount: 0,
          cachedContentTokenCount: 0,
        },
        data: cached.data,
      };
    }

    let quotaDate: string | null = null;
    if (params.userId && this.dbService.isConfigured && this.quotaService) {
      quotaDate = await this.quotaService.reserveQuota(params.userId, "fast");
    }

    try {
      const res = await this.gemini.generateContentJson({
        systemInstruction: params.systemInstruction,
        userPrompt: params.userPrompt,
        schema: params.schema,
        taskMode: "quick",
        temperature: 0.15,
        maxOutputTokens: params.maxOutputTokens,
        responseMimeType: "application/json",
        thinkingBudget: 0,
      });

      this.setCached(params.cacheKey, res.model, res.data);
      this.telemetry.recordAiSuccess({
        operation: params.operation,
        model: res.model,
        promptPrepMs: 0,
        providerCallMs: res.providerCallMs,
        responseParseMs: res.responseParseMs,
        totalLatencyMs: res.latencyMs,
        promptTokenCount: res.usage.promptTokenCount,
        candidatesTokenCount: res.usage.candidatesTokenCount,
        totalTokenCount: res.usage.totalTokenCount,
        thoughtsTokenCount: res.usage.thoughtsTokenCount,
      });

      if (params.userId && quotaDate && this.quotaService) {
        await this.quotaService.commitQuota(
          params.userId,
          quotaDate,
          res.usage.promptTokenCount + res.usage.candidatesTokenCount,
        );
      }

      return {
        source: "ai" as const,
        cacheHit: false,
        model: res.model,
        latencyMs: res.latencyMs,
        usage: res.usage,
        data: res.data,
      };
    } catch (err) {
      if (params.userId && quotaDate && this.quotaService) {
        await this.quotaService.releaseQuota(params.userId, quotaDate).catch(() => {});
      }
      if (err instanceof ShopAiKeyError) {
        this.telemetry.recordAiError({
          operation: params.operation,
          model: err.options?.model || "auto",
          errorCode: err.code,
          promptPrepMs: 0,
          providerCallMs: Date.now() - start,
          responseParseMs: 0,
          totalLatencyMs: Date.now() - start,
        });
        throw mapShopAiKeyErrorToHttpException(err);
      }
      this.logger.warn(`Tool ${params.operation} failed: ${String(err)}`);
      throw err;
    }
  }

  async grammarCheck(input: {
    text: string;
    mode?: "grammar" | "spelling" | "rewrite" | "explain";
    useAi?: boolean;
    userId?: string;
  }) {
    const trimmed = input.text.trim();
    const localAnalysis = await this.writingService.analyzeLocal(trimmed);

    if (!input.useAi) {
      return {
        source: "local" as const,
        cacheHit: false,
        model: "local-rules",
        latencyMs: 0,
        usage: {
          promptTokenCount: 0,
          candidatesTokenCount: 0,
          totalTokenCount: 0,
          thoughtsTokenCount: 0,
          cachedContentTokenCount: 0,
        },
        localAnalysis,
        result: null,
      };
    }

    const mode = input.mode ?? "grammar";
    const key = this.makeKey("grammar_check", trimmed, mode);
    const out = await this.runCachedJsonTool({
      operation: `tool_grammar_${mode}`,
      cacheKey: key,
      systemInstruction:
        'You are an English grammar & spelling checker. Analyze the text in 1 JSON response (no markdown). Quote exact substrings in `original`. Explain concisely in Vietnamese. Schema: {"correctedText":str,"summaryVi":str,"issues":[{"type":"grammar"|"spelling"|"punctuation"|"style","original":str,"correction":str,"explanationVi":str}]}. Max 10 issues.',
      userPrompt: `Focus: ${mode}\nText:\n${trimmed}`,
      schema: grammarCheckSchema,
      maxOutputTokens: 520,
      userId: input.userId,
    });

    return {
      ...out,
      localAnalysis,
      result: out.data,
    };
  }

  async paraphrase(input: {
    text: string;
    tone?: "academic" | "formal" | "clear";
    userId?: string;
  }) {
    const tone = input.tone ?? "academic";
    const trimmed = input.text.trim();
    return this.runCachedJsonTool({
      operation: "tool_paraphrase",
      cacheKey: this.makeKey("paraphrase", trimmed, tone),
      systemInstruction:
        'Paraphrase the English text accurately in the requested tone without changing meaning. Output ONLY JSON: {"paraphrased":str,"alternatives":[str],"keyChangesVi":str}. Keep keyChangesVi concise in Vietnamese.',
      userPrompt: `Tone: ${tone}\nText:\n${trimmed}`,
      schema: paraphraseSchema,
      maxOutputTokens: 380,
      userId: input.userId,
    });
  }

  async improveVocabulary(input: { text: string; targetBand?: number; userId?: string }) {
    const band = input.targetBand ?? 7.5;
    const trimmed = input.text.trim();
    return this.runCachedJsonTool({
      operation: "tool_vocabulary",
      cacheKey: this.makeKey("vocab", trimmed, String(band)),
      systemInstruction:
        'Suggest stronger natural academic collocations & Band-appropriate vocabulary upgrades for the text. Output ONLY JSON: {"overallNoteVi":str,"upgrades":[{"original":str,"suggested":str,"partOfSpeech":str,"explanationVi":str}]}. Max 8 upgrades, concise Vietnamese notes.',
      userPrompt: `Target Band: ${band}\nText:\n${trimmed}`,
      schema: vocabularySchema,
      maxOutputTokens: 450,
      userId: input.userId,
    });
  }

  async improveSentence(input: { text: string; userId?: string }) {
    const trimmed = input.text.trim();
    return this.runCachedJsonTool({
      operation: "tool_sentence",
      cacheKey: this.makeKey("sentence", trimmed),
      systemInstruction:
        'Improve sentence clarity, grammar, and academic flow while keeping original meaning. Output ONLY JSON: {"improved":str,"explanationVi":str,"grammarPoints":[str]}. Concise Vietnamese explanation.',
      userPrompt: `Sentence:\n${trimmed}`,
      schema: sentenceSchema,
      maxOutputTokens: 340,
      userId: input.userId,
    });
  }

  async generateOutline(input: {
    topic: string;
    task?: 1 | 2;
    questionType?: string;
    userId?: string;
  }) {
    const trimmed = input.topic.trim();
    const task = input.task ?? 2;
    return this.runCachedJsonTool({
      operation: "tool_outline",
      cacheKey: this.makeKey("outline", trimmed, `${task}:${input.questionType ?? ""}`),
      systemInstruction:
        'Create a concise IELTS Writing outline in English with brief key vocabulary. Output ONLY JSON: {"thesis":str,"paragraphs":[{"heading":str,"mainIdea":str,"supportingPoints":[str]}],"keyVocabulary":[str]}. Keep compact.',
      userPrompt: `IELTS Task ${task} (${input.questionType ?? "essay"}):\n${trimmed}`,
      schema: outlineSchema,
      maxOutputTokens: 460,
      userId: input.userId,
    });
  }
}
