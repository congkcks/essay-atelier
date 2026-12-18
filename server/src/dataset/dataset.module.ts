import fs from "node:fs";
import path from "node:path";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Global,
  Injectable,
  Module,
  Post,
  Query,
} from "@nestjs/common";
import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { IsString } from "class-validator";
import { DatabaseService } from "../db/database.service";
import {
  dictionaryEntries,
  errorPatterns,
  knowledgeItems,
  sampleEssays,
  writingPrompts,
} from "../db/schema";
import {
  mapErrorCategoryToGroup,
  resolveDatasetDir,
  streamJsonArrayObjects,
} from "./dataset-importer.lib";
import { LocalDatasetService } from "./local-dataset.service";
import { TOPIC_REPOSITORY } from "./topic.repository";

class CheckGrammarDto {
  @IsString()
  id!: string;

  @IsString()
  selectedOption!: string;
}

type LocalErrorItem = {
  id: string;
  incorrect: string;
  correct: string;
  category: string;
  errorGroup: "G" | "V" | "C" | "T";
  cefrLevel: string | null;
  explanationVi: string | null;
  explanationEn: string | null;
};

const VOCAB_FILE_MAP: Record<string, string> = {
  vocabulary: "data/vocabulary/topic_vocabulary.json",
  collocation: "data/vocabulary/collocations.json",
  idiom: "data/vocabulary/idioms.json",
  phrasal_verb: "data/vocabulary/phrasal_verbs.json",
  confusing_word: "data/vocabulary/confusing_words.json",
  verb_form: "data/vocabulary/verb_forms.json",
};

@Injectable()
export class DatasetService {
  private localErrorCache: LocalErrorItem[] | null = null;
  private localGrammarCache: Array<Record<string, unknown>> | null = null;

  constructor(
    private readonly dbService: DatabaseService,
    private readonly localDataset: LocalDatasetService,
  ) {}

  private getDatasetRoot(): string | null {
    return resolveDatasetDir(undefined, "ielts-writing-dataset");
  }

  private async loadLocalErrors() {
    if (this.localErrorCache) return this.localErrorCache;
    const root = this.getDatasetRoot();
    if (!root) return [];
    const filePath = path.join(root, "data/grammar/error_correction.json");
    if (!fs.existsSync(filePath)) return [];

    const items: LocalErrorItem[] = [];
    for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(filePath)) {
      const id = String(raw["id"] ?? "");
      const incorrect = String(raw["incorrect"] ?? "").trim();
      const correct = String(raw["correct"] ?? "").trim();
      const category = String(raw["category"] ?? "grammar");
      if (!id || !incorrect) continue;
      items.push({
        id,
        incorrect,
        correct,
        category,
        errorGroup: mapErrorCategoryToGroup(category),
        cefrLevel: typeof raw["level"] === "string" ? raw["level"] : null,
        explanationVi:
          typeof raw["explanation_vi"] === "string" ? raw["explanation_vi"] : null,
        explanationEn:
          typeof raw["explanation_en"] === "string" ? raw["explanation_en"] : null,
      });
    }
    this.localErrorCache = items;
    return items;
  }

  private async loadLocalGrammar() {
    if (this.localGrammarCache) return this.localGrammarCache;
    const root = this.getDatasetRoot();
    if (!root) return [];
    const filePath = path.join(root, "data/grammar/grammar_exercises.json");
    if (!fs.existsSync(filePath)) return [];
    const items: Array<Record<string, unknown>> = [];
    for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(filePath)) {
      items.push(raw);
    }
    this.localGrammarCache = items;
    return items;
  }

  async getSummary() {
    const localMeta = await this.localDataset.getMeta();
    const localErrors = await this.loadLocalErrors();
    const localGrammar = await this.loadLocalGrammar();

    if (!this.dbService.isConfigured) {
      return {
        prompts: localMeta.counts.total,
        sampleEssays: 1314,
        errorPatterns: localErrors.length,
        knowledgeItems: localGrammar.length + 4650,
        dictionaryEntries: 26214,
        source: "local_dataset",
      };
    }

    const db = this.dbService.db;
    const [prompts, samples, errors, knowledge, dict] = await Promise.all([
      db.select({ c: sql<number>`count(*)::int` }).from(writingPrompts),
      db.select({ c: sql<number>`count(*)::int` }).from(sampleEssays),
      db.select({ c: sql<number>`count(*)::int` }).from(errorPatterns),
      db.select({ c: sql<number>`count(*)::int` }).from(knowledgeItems),
      db.select({ c: sql<number>`count(*)::int` }).from(dictionaryEntries),
    ]);

    return {
      prompts: Math.max(prompts[0]?.c ?? 0, localMeta.counts.total),
      sampleEssays: Math.max(samples[0]?.c ?? 0, 1314),
      errorPatterns: Math.max(errors[0]?.c ?? 0, localErrors.length),
      knowledgeItems: Math.max(knowledge[0]?.c ?? 0, localGrammar.length + 4650),
      dictionaryEntries: Math.max(dict[0]?.c ?? 0, 26214),
      source: "hybrid",
    };
  }

  async listErrors(params: {
    group?: string;
    category?: string;
    level?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(50, Math.max(1, params.limit ?? 20));

    if (this.dbService.isConfigured) {
      const db = this.dbService.db;
      const [cntRow] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(errorPatterns);
      if ((cntRow?.total ?? 0) > 0) {
        const offset = (page - 1) * limit;
        const conditions = [];
        if (params.group) conditions.push(eq(errorPatterns.errorGroup, params.group));
        if (params.category) conditions.push(eq(errorPatterns.category, params.category));
        if (params.level) conditions.push(eq(errorPatterns.cefrLevel, params.level));
        if (params.search?.trim()) {
          const q = `%${params.search.trim()}%`;
          conditions.push(
            or(
              ilike(errorPatterns.incorrect, q),
              ilike(errorPatterns.correct, q),
              ilike(errorPatterns.category, q),
            )!,
          );
        }
        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
        const [totalRow, items, catRows] = await Promise.all([
          db
            .select({ total: sql<number>`count(*)::int` })
            .from(errorPatterns)
            .where(whereClause),
          db
            .select()
            .from(errorPatterns)
            .where(whereClause)
            .orderBy(asc(errorPatterns.category), asc(errorPatterns.id))
            .limit(limit)
            .offset(offset),
          db
            .selectDistinct({ category: errorPatterns.category, group: errorPatterns.errorGroup })
            .from(errorPatterns)
            .orderBy(asc(errorPatterns.category)),
        ]);

        return {
          items,
          categories: catRows,
          pagination: {
            page,
            limit,
            total: totalRow[0]?.total ?? 0,
            totalPages: Math.max(1, Math.ceil((totalRow[0]?.total ?? 0) / limit)),
          },
        };
      }
    }

    // Local dataset fallback (zero DB storage required)
    let all = await this.loadLocalErrors();
    const catMap = new Map<string, string>();
    for (const e of all) {
      if (!catMap.has(e.category)) catMap.set(e.category, e.errorGroup);
    }

    if (params.group) all = all.filter((e) => e.errorGroup === params.group);
    if (params.category) all = all.filter((e) => e.category === params.category);
    if (params.level) all = all.filter((e) => e.cefrLevel === params.level);
    if (params.search?.trim()) {
      const q = params.search.trim().toLowerCase();
      all = all.filter(
        (e) =>
          e.incorrect.toLowerCase().includes(q) ||
          e.correct.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q),
      );
    }

    const total = all.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    return {
      items: all.slice(offset, offset + limit),
      categories: Array.from(catMap.entries())
        .map(([category, group]) => ({ category, group }))
        .sort((a, b) => a.category.localeCompare(b.category)),
      pagination: { page, limit, total, totalPages },
    };
  }

  async listGrammarExercises(params: { level?: string; category?: string; limit?: number }) {
    const limit = Math.min(60, Math.max(1, params.limit ?? 20));
    if (this.dbService.isConfigured) {
      const db = this.dbService.db;
      const conditions = [eq(knowledgeItems.itemType, "grammar_exercise")];
      if (params.level) conditions.push(eq(knowledgeItems.cefrLevel, params.level));
      if (params.category) conditions.push(eq(knowledgeItems.category, params.category));

      const rows = await db
        .select()
        .from(knowledgeItems)
        .where(and(...conditions))
        .orderBy(asc(knowledgeItems.cefrLevel), asc(knowledgeItems.id))
        .limit(limit);

      if (rows.length > 0) {
        return {
          items: rows.map((r) => {
            const p = r.payload as Record<string, unknown>;
            return {
              id: r.id,
              category: r.category,
              level: r.cefrLevel,
              question: String(p["question"] ?? ""),
              options: Array.isArray(p["options"]) ? p["options"] : [],
            };
          }),
        };
      }
    }

    let items = await this.loadLocalGrammar();
    if (params.level) items = items.filter((r) => String(r["level"] ?? "") === params.level);
    if (params.category) {
      items = items.filter((r) => String(r["category"] ?? "") === params.category);
    }

    return {
      items: items.slice(0, limit).map((r) => ({
        id: String(r["id"] ?? ""),
        category: String(r["category"] ?? "grammar"),
        level: String(r["level"] ?? "B1"),
        question: String(r["question"] ?? ""),
        options: Array.isArray(r["options"]) ? r["options"] : [],
      })),
    };
  }

  async checkGrammarAnswer(id: string, selectedOption: string) {
    if (this.dbService.isConfigured) {
      const [row] = await this.dbService.db
        .select()
        .from(knowledgeItems)
        .where(and(eq(knowledgeItems.id, id), eq(knowledgeItems.itemType, "grammar_exercise")))
        .limit(1);

      if (row) {
        const p = row.payload as Record<string, unknown>;
        const answer = String(p["answer"] ?? "");
        return {
          id,
          isCorrect: selectedOption.trim() === answer.trim(),
          correctAnswer: answer,
          explanationVi: String(p["explanation_vi"] ?? ""),
        };
      }
    }

    const items = await this.loadLocalGrammar();
    const found = items.find((r) => String(r["id"] ?? "") === id);
    if (!found) throw new BadRequestException("Không tìm thấy bài tập ngữ pháp.");
    const answer = String(found["answer"] ?? "");
    return {
      id,
      isCorrect: selectedOption.trim() === answer.trim(),
      correctAnswer: answer,
      explanationVi: String(found["explanation_vi"] ?? ""),
    };
  }

  async listVocabulary(params: {
    itemType?: string;
    level?: string;
    topic?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const allowedTypes = Object.keys(VOCAB_FILE_MAP);
    const itemType = allowedTypes.includes(params.itemType ?? "") ? params.itemType! : "vocabulary";
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(50, Math.max(1, params.limit ?? 24));
    const offset = (page - 1) * limit;

    if (this.dbService.isConfigured) {
      const db = this.dbService.db;
      const [cnt] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(knowledgeItems)
        .where(eq(knowledgeItems.itemType, itemType));

      if ((cnt?.total ?? 0) > 0) {
        const conditions = [eq(knowledgeItems.itemType, itemType)];
        if (params.level) conditions.push(eq(knowledgeItems.cefrLevel, params.level));
        if (params.topic) conditions.push(eq(knowledgeItems.topic, params.topic));
        if (params.search?.trim()) {
          const q = `%${params.search.trim()}%`;
          conditions.push(or(ilike(knowledgeItems.term, q), ilike(knowledgeItems.topic, q))!);
        }

        const whereClause = and(...conditions);
        const [totalRow, rows] = await Promise.all([
          db
            .select({ total: sql<number>`count(*)::int` })
            .from(knowledgeItems)
            .where(whereClause),
          db
            .select()
            .from(knowledgeItems)
            .where(whereClause)
            .orderBy(asc(knowledgeItems.cefrLevel), asc(knowledgeItems.term))
            .limit(limit)
            .offset(offset),
        ]);

        return {
          items: rows.map((r) => ({
            id: r.id,
            itemType: r.itemType,
            level: r.cefrLevel,
            topic: r.topic,
            term: r.term,
            payload: r.payload,
          })),
          pagination: {
            page,
            limit,
            total: totalRow[0]?.total ?? 0,
            totalPages: Math.max(1, Math.ceil((totalRow[0]?.total ?? 0) / limit)),
          },
        };
      }
    }

    const root = this.getDatasetRoot();
    if (!root) {
      return { items: [], pagination: { page, limit, total: 0, totalPages: 1 } };
    }
    const filePath = path.join(root, VOCAB_FILE_MAP[itemType]!);
    if (!fs.existsSync(filePath)) {
      return { items: [], pagination: { page, limit, total: 0, totalPages: 1 } };
    }

    const q = params.search?.trim().toLowerCase() ?? "";
    const matched: Array<{
      id: string;
      itemType: string;
      level: string | null;
      topic: string | null;
      term: string | null;
      payload: Record<string, unknown>;
    }> = [];
    let total = 0;

    for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(filePath)) {
      const level = typeof raw["level"] === "string" ? raw["level"] : null;
      const topic =
        typeof raw["topic"] === "string"
          ? raw["topic"]
          : typeof raw["group"] === "string"
            ? raw["group"]
            : null;
      const term =
        typeof raw["term"] === "string"
          ? raw["term"]
          : typeof raw["headword"] === "string"
            ? raw["headword"]
            : typeof raw["idiom"] === "string"
              ? raw["idiom"]
              : typeof raw["phrasal_verb"] === "string"
                ? raw["phrasal_verb"]
                : typeof raw["base"] === "string"
                  ? raw["base"]
                  : null;

      if (params.level && level !== params.level) continue;
      if (params.topic && topic?.toLowerCase() !== params.topic.toLowerCase()) continue;
      if (q) {
        const hay = `${term ?? ""} ${topic ?? ""} ${JSON.stringify(raw)}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      if (total >= offset && matched.length < limit) {
        matched.push({
          id: String(raw["id"] ?? `local_${itemType}_${total}`),
          itemType,
          level,
          topic,
          term,
          payload: raw,
        });
      }
      total++;
    }

    return {
      items: matched,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async listPractice(type?: string) {
    const itemType = type === "translation" ? "translation" : "paraphrase";
    if (this.dbService.isConfigured) {
      const rows = await this.dbService.db
        .select()
        .from(knowledgeItems)
        .where(eq(knowledgeItems.itemType, itemType))
        .limit(30);
      if (rows.length > 0) {
        return {
          items: rows.map((r) => ({ id: r.id, ...(r.payload as Record<string, unknown>) })),
        };
      }
    }

    const root = this.getDatasetRoot();
    if (!root) return { items: [] };
    const rel =
      itemType === "translation"
        ? "data/practice/translation_vi_en.json"
        : "data/practice/paraphrasing.json";
    const filePath = path.join(root, rel);
    if (!fs.existsSync(filePath)) return { items: [] };

    const items: Array<Record<string, unknown>> = [];
    for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(filePath)) {
      items.push(raw);
      if (items.length >= 30) break;
    }
    return { items };
  }

  async lookupDictionary(q: string) {
    const term = q.trim().toLowerCase();
    if (!term) return { items: [] };

    if (this.dbService.isConfigured) {
      const rows = await this.dbService.db
        .select()
        .from(dictionaryEntries)
        .where(ilike(dictionaryEntries.normalizedTerm, `${term}%`))
        .orderBy(asc(dictionaryEntries.familiarityRank))
        .limit(15);
      if (rows.length > 0) return { items: rows };
    }

    const root = this.getDatasetRoot();
    if (!root) return { items: [] };
    const filePath = path.join(root, "data/vocabulary/dictionary_reference.json");
    if (!fs.existsSync(filePath)) return { items: [] };

    const matches: Array<{
      id: string;
      term: string;
      definition: string;
      familiarityRank: number | null;
    }> = [];
    for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(filePath)) {
      const t = String(raw["term"] ?? "");
      if (t.toLowerCase().startsWith(term)) {
        matches.push({
          id: String(raw["id"] ?? t),
          term: t,
          definition: String(raw["definition"] ?? ""),
          familiarityRank:
            typeof raw["familiarity_rank"] === "number" ? raw["familiarity_rank"] : null,
        });
        if (matches.length >= 15) break;
      }
    }
    return { items: matches };
  }

  async listSampleEssays(params: { page?: number; limit?: number; minBand?: number }) {
    return this.localDataset.listSampleEssays(params);
  }
}

@Controller("dataset")
export class DatasetController {
  constructor(private readonly datasetService: DatasetService) {}

  @Get("summary")
  summary() {
    return this.datasetService.getSummary();
  }

  @Get("errors")
  errors(
    @Query("group") group?: string,
    @Query("category") category?: string,
    @Query("level") level?: string,
    @Query("search") search?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.datasetService.listErrors({
      group,
      category,
      level,
      search,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
    });
  }

  @Get("grammar")
  grammar(
    @Query("level") level?: string,
    @Query("category") category?: string,
    @Query("limit") limit?: string,
  ) {
    return this.datasetService.listGrammarExercises({
      level,
      category,
      limit: limit ? Number(limit) : 20,
    });
  }

  @Post("grammar/check")
  checkGrammar(@Body() body: CheckGrammarDto) {
    return this.datasetService.checkGrammarAnswer(body.id, body.selectedOption);
  }

  @Get("vocabulary")
  vocabulary(
    @Query("itemType") itemType?: string,
    @Query("level") level?: string,
    @Query("topic") topic?: string,
    @Query("search") search?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.datasetService.listVocabulary({
      itemType,
      level,
      topic,
      search,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 24,
    });
  }

  @Get("practice")
  practice(@Query("type") type?: string) {
    return this.datasetService.listPractice(type);
  }

  @Get("dictionary")
  dictionary(@Query("q") q = "") {
    return this.datasetService.lookupDictionary(q);
  }

  @Get("samples")
  samples(
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("minBand") minBand?: string,
  ) {
    return this.datasetService.listSampleEssays({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 8,
      minBand: minBand ? Number(minBand) : undefined,
    });
  }
}

@Global()
@Module({
  controllers: [DatasetController],
  providers: [
    DatasetService,
    LocalDatasetService,
    { provide: TOPIC_REPOSITORY, useExisting: LocalDatasetService },
  ],
  exports: [DatasetService, LocalDatasetService, TOPIC_REPOSITORY],
})
export class DatasetModule {}
