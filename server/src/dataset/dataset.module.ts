import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  Post,
  Query,
} from "@nestjs/common";
import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { IsString } from "class-validator";
import { DatabaseService } from "../db/database.service";
import { LocalDatasetService } from "./local-dataset.service";
import { TOPIC_REPOSITORY } from "./topic.repository";
import {
  dictionaryEntries,
  errorPatterns,
  knowledgeItems,
  sampleEssays,
  writingPrompts,
} from "../db/schema";

class CheckGrammarDto {
  @IsString()
  id!: string;

  @IsString()
  selectedOption!: string;
}

@Injectable()
export class DatasetService {
  constructor(private readonly dbService: DatabaseService) {}

  async getSummary() {
    const db = this.dbService.db;
    const [prompts, samples, errors, knowledge, dict] = await Promise.all([
      db.select({ c: sql<number>`count(*)::int` }).from(writingPrompts),
      db.select({ c: sql<number>`count(*)::int` }).from(sampleEssays),
      db.select({ c: sql<number>`count(*)::int` }).from(errorPatterns),
      db.select({ c: sql<number>`count(*)::int` }).from(knowledgeItems),
      db.select({ c: sql<number>`count(*)::int` }).from(dictionaryEntries),
    ]);

    return {
      prompts: prompts[0]?.c ?? 0,
      sampleEssays: samples[0]?.c ?? 0,
      errorPatterns: errors[0]?.c ?? 0,
      knowledgeItems: knowledge[0]?.c ?? 0,
      dictionaryEntries: dict[0]?.c ?? 0,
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
    const db = this.dbService.db;
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(50, Math.max(1, params.limit ?? 20));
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

  async listGrammarExercises(params: { level?: string; category?: string; limit?: number }) {
    const db = this.dbService.db;
    const limit = Math.min(60, Math.max(1, params.limit ?? 20));
    const conditions = [eq(knowledgeItems.itemType, "grammar_exercise")];
    if (params.level) conditions.push(eq(knowledgeItems.cefrLevel, params.level));
    if (params.category) conditions.push(eq(knowledgeItems.category, params.category));

    const rows = await db
      .select()
      .from(knowledgeItems)
      .where(and(...conditions))
      .orderBy(asc(knowledgeItems.cefrLevel), asc(knowledgeItems.id))
      .limit(limit);

    // Do not leak answer/explanation before user submits quiz answer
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

  async checkGrammarAnswer(id: string, selectedOption: string) {
    const [row] = await this.dbService.db
      .select()
      .from(knowledgeItems)
      .where(and(eq(knowledgeItems.id, id), eq(knowledgeItems.itemType, "grammar_exercise")))
      .limit(1);

    if (!row) throw new BadRequestException("Không tìm thấy bài tập ngữ pháp.");
    const p = row.payload as Record<string, unknown>;
    const answer = String(p["answer"] ?? "");
    const isCorrect = selectedOption.trim() === answer.trim();
    return {
      id,
      isCorrect,
      correctAnswer: answer,
      explanationVi: String(p["explanation_vi"] ?? ""),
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
    const db = this.dbService.db;
    const allowedTypes = [
      "vocabulary",
      "collocation",
      "idiom",
      "phrasal_verb",
      "confusing_word",
      "verb_form",
    ];
    const itemType = allowedTypes.includes(params.itemType ?? "") ? params.itemType! : "vocabulary";
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(50, Math.max(1, params.limit ?? 24));
    const offset = (page - 1) * limit;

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

  async listPractice(type?: string) {
    const itemType = type === "translation" ? "translation" : "paraphrase";
    const rows = await this.dbService.db
      .select()
      .from(knowledgeItems)
      .where(eq(knowledgeItems.itemType, itemType))
      .limit(30);
    return {
      items: rows.map((r) => ({ id: r.id, ...(r.payload as Record<string, unknown>) })),
    };
  }

  async lookupDictionary(q: string) {
    const term = q.trim().toLowerCase();
    if (!term) return { items: [] };
    const rows = await this.dbService.db
      .select()
      .from(dictionaryEntries)
      .where(ilike(dictionaryEntries.normalizedTerm, `${term}%`))
      .orderBy(asc(dictionaryEntries.familiarityRank))
      .limit(15);
    return { items: rows };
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
}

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
