import { Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { DatabaseService } from "../db/database.service";
import { LocalDatasetService } from "../dataset/local-dataset.service";
import { drafts, sampleEssays, submissions, writingPrompts } from "../db/schema";

export interface TopicQueryFilter {
  task?: number;
  examModule?: string;
  questionType?: string;
  cefrLevel?: string;
  difficulty?: string;
  topic?: string;
  search?: string;
  status?: "completed" | "in_progress" | "unattempted";
  page?: number;
  limit?: number;
  userId?: string;
}

@Injectable()
export class TopicsService {
  private metaCache: { expiresAt: number; data: unknown } | null = null;

  constructor(
    private readonly dbService: DatabaseService,
    private readonly localDataset: LocalDatasetService,
  ) {}

  invalidateMetaCache() {
    this.metaCache = null;
  }

  async getMeta() {
    if (!this.dbService.isConfigured) {
      return this.localDataset.getMeta();
    }
    if (this.metaCache && Date.now() < this.metaCache.expiresAt) {
      return this.metaCache.data;
    }

    const db = this.dbService.db;
    const [counts] = await db
      .select({
        total: sql<number>`count(*)::int`,
        task1Count: sql<number>`count(*) filter (where ${writingPrompts.task} = 1)::int`,
        task2Count: sql<number>`count(*) filter (where ${writingPrompts.task} = 2)::int`,
      })
      .from(writingPrompts)
      .where(eq(writingPrompts.isPublished, true));

    const topicRows = await db
      .selectDistinct({ topic: writingPrompts.topic })
      .from(writingPrompts)
      .where(eq(writingPrompts.isPublished, true))
      .orderBy(asc(writingPrompts.topic));

    const typeRows = await db
      .selectDistinct({ questionType: writingPrompts.questionType, task: writingPrompts.task })
      .from(writingPrompts)
      .where(eq(writingPrompts.isPublished, true))
      .orderBy(asc(writingPrompts.task), asc(writingPrompts.questionType));

    const levelRows = await db
      .selectDistinct({ cefrLevel: writingPrompts.cefrLevel })
      .from(writingPrompts)
      .where(eq(writingPrompts.isPublished, true));

    const data = {
      counts: counts ?? { total: 0, task1Count: 0, task2Count: 0 },
      topics: topicRows.map((r) => r.topic),
      questionTypes: typeRows,
      cefrLevels: levelRows.map((r) => r.cefrLevel),
    };

    this.metaCache = { expiresAt: Date.now() + 5 * 60 * 1000, data };
    return data;
  }

  async listTopics(filter: TopicQueryFilter) {
    if (!this.dbService.isConfigured) {
      const local = await this.localDataset.listTopics({
        task: filter.task,
        examModule: filter.examModule,
        questionType: filter.questionType,
        category: filter.topic,
        search: filter.search,
        page: filter.page,
        limit: filter.limit,
      });
      return {
        items: local.items.map((item) => ({
          id: item.id,
          task: item.task,
          examModule: item.examModule,
          topic: item.category,
          questionType: item.questionType,
          cefrLevel: item.levelLabel,
          difficulty: "chưa xác định",
          prompt: item.prompt,
          minWords: item.minWords,
          timeLimitMinutes: item.timeLimitMinutes,
          figure: item.figure,
          bulletPoints: item.bulletPoints,
          register: item.register,
          hintVi: item.hintVi,
          sourceId: item.sourceId,
          synthetic: true,
          sampleCount: 0,
          userProgress: null,
        })),
        pagination: local.pagination,
      };
    }
    const db = this.dbService.db;
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(50, Math.max(1, filter.limit ?? 18));
    const offset = (page - 1) * limit;

    const conditions = [eq(writingPrompts.isPublished, true)];
    if (filter.task === 1 || filter.task === 2) {
      conditions.push(eq(writingPrompts.task, filter.task));
    }
    if (filter.examModule) {
      conditions.push(eq(writingPrompts.examModule, filter.examModule));
    }
    if (filter.questionType) {
      conditions.push(eq(writingPrompts.questionType, filter.questionType));
    }
    if (filter.cefrLevel) {
      conditions.push(eq(writingPrompts.cefrLevel, filter.cefrLevel));
    }
    if (filter.difficulty) {
      conditions.push(eq(writingPrompts.difficulty, filter.difficulty));
    }
    if (filter.topic) {
      conditions.push(eq(writingPrompts.topic, filter.topic));
    }
    if (filter.search?.trim()) {
      const q = `%${filter.search.trim()}%`;
      conditions.push(or(ilike(writingPrompts.prompt, q), ilike(writingPrompts.topic, q))!);
    }

    if (filter.userId && filter.status) {
      if (filter.status === "completed") {
        conditions.push(
          sql`exists (select 1 from public.submissions s where s.prompt_id = ${writingPrompts.id} and s.user_id = ${filter.userId} and s.status = 'completed')`,
        );
      } else if (filter.status === "in_progress") {
        conditions.push(
          sql`exists (select 1 from public.drafts d where d.prompt_id = ${writingPrompts.id} and d.user_id = ${filter.userId} and length(trim(d.content)) > 0)`,
        );
      } else if (filter.status === "unattempted") {
        conditions.push(
          sql`not exists (select 1 from public.submissions s where s.prompt_id = ${writingPrompts.id} and s.user_id = ${filter.userId})`,
        );
      }
    }

    const whereClause = and(...conditions);

    const [totalRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(writingPrompts)
      .where(whereClause);

    const rows = await db
      .select({
        id: writingPrompts.id,
        task: writingPrompts.task,
        examModule: writingPrompts.examModule,
        topic: writingPrompts.topic,
        questionType: writingPrompts.questionType,
        cefrLevel: writingPrompts.cefrLevel,
        difficulty: writingPrompts.difficulty,
        prompt: writingPrompts.prompt,
        minWords: writingPrompts.minWords,
        timeLimitMinutes: writingPrompts.timeLimitMinutes,
        figure: writingPrompts.figure,
        bulletPoints: writingPrompts.bulletPoints,
        register: writingPrompts.register,
        hintVi: writingPrompts.hintVi,
        sourceId: writingPrompts.sourceId,
        synthetic: writingPrompts.synthetic,
      })
      .from(writingPrompts)
      .where(whereClause)
      .orderBy(asc(writingPrompts.task), asc(writingPrompts.topic), asc(writingPrompts.id))
      .limit(limit)
      .offset(offset);

    const promptIds = rows.map((r) => r.id);
    const sampleCountMap = new Map<string, number>();
    const userStatusMap = new Map<
      string,
      { completedCount: number; bestBand: number | null; hasDraft: boolean; draftWords: number }
    >();

    if (promptIds.length > 0) {
      const sampleCounts = await db
        .select({
          promptId: sampleEssays.promptId,
          cnt: sql<number>`count(*)::int`,
        })
        .from(sampleEssays)
        .where(
          and(inArray(sampleEssays.promptId, promptIds), eq(sampleEssays.referenceCandidate, true)),
        )
        .groupBy(sampleEssays.promptId);

      for (const sc of sampleCounts) sampleCountMap.set(sc.promptId, sc.cnt);

      if (filter.userId) {
        const [subStats, draftStats] = await Promise.all([
          db
            .select({
              promptId: submissions.promptId,
              completedCount: sql<number>`count(*) filter (where ${submissions.status} = 'completed')::int`,
              bestBand: sql<string | null>`max(${submissions.overallBand})`,
            })
            .from(submissions)
            .where(
              and(eq(submissions.userId, filter.userId), inArray(submissions.promptId, promptIds)),
            )
            .groupBy(submissions.promptId),
          db
            .select({
              promptId: drafts.promptId,
              wordCount: drafts.wordCount,
            })
            .from(drafts)
            .where(and(eq(drafts.userId, filter.userId), inArray(drafts.promptId, promptIds))),
        ]);

        for (const st of subStats) {
          userStatusMap.set(st.promptId, {
            completedCount: st.completedCount,
            bestBand: st.bestBand ? Number(st.bestBand) : null,
            hasDraft: false,
            draftWords: 0,
          });
        }
        for (const dr of draftStats) {
          const prev = userStatusMap.get(dr.promptId) ?? {
            completedCount: 0,
            bestBand: null,
            hasDraft: false,
            draftWords: 0,
          };
          prev.hasDraft = dr.wordCount > 0;
          prev.draftWords = dr.wordCount;
          userStatusMap.set(dr.promptId, prev);
        }
      }
    }

    return {
      items: rows.map((r) => ({
        ...r,
        sampleCount: sampleCountMap.get(r.id) ?? 0,
        userProgress: userStatusMap.get(r.id) ?? null,
      })),
      pagination: {
        page,
        limit,
        total: totalRow?.total ?? 0,
        totalPages: Math.max(1, Math.ceil((totalRow?.total ?? 0) / limit)),
      },
    };
  }

  async getTopicById(id: string, userId?: string) {
    if (!this.dbService.isConfigured) {
      const item = await this.localDataset.getTopicById(id);
      return {
        id: item.id,
        task: item.task,
        examModule: item.examModule,
        topic: item.category,
        questionType: item.questionType,
        cefrLevel: item.levelLabel,
        difficulty: "chưa xác định",
        prompt: item.prompt,
        minWords: item.minWords,
        timeLimitMinutes: item.timeLimitMinutes,
        figure: item.figure,
        bulletPoints: item.bulletPoints,
        register: item.register,
        hintVi: item.hintVi,
        sourceId: item.sourceId,
        license: item.license,
        synthetic: true,
        sampleCount: 0,
        draft: null,
      };
    }
    const db = this.dbService.db;
    const [prompt] = await db
      .select()
      .from(writingPrompts)
      .where(eq(writingPrompts.id, id))
      .limit(1);

    if (!prompt) {
      throw new NotFoundException("Không tìm thấy đề bài.");
    }

    const [sampleCountRow] = await db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(sampleEssays)
      .where(and(eq(sampleEssays.promptId, id), eq(sampleEssays.referenceCandidate, true)));

    let draft = null;
    if (userId) {
      const [d] = await db
        .select()
        .from(drafts)
        .where(and(eq(drafts.userId, userId), eq(drafts.promptId, id)))
        .limit(1);
      draft = d ?? null;
    }

    return {
      ...prompt,
      sampleCount: sampleCountRow?.cnt ?? 0,
      draft,
    };
  }

  async getDatasetSamples(promptId: string) {
    if (!this.dbService.isConfigured) {
      const items = await this.localDataset.getSampleEssaysByPromptId(promptId, 3);
      return {
        promptId,
        source: "dataset",
        items: items.map((r) => ({
          id: r.id,
          essay: r.essay,
          wordCount: r.wordCount,
          scores: r.scores,
          referenceCandidate: r.referenceCandidate,
          scoreOrigin: r.scoreOrigin,
          humanVerified: r.humanVerified,
          license: r.license,
        })),
      };
    }
    const db = this.dbService.db;
    const rows = await db
      .select()
      .from(sampleEssays)
      .where(eq(sampleEssays.promptId, promptId))
      .orderBy(desc(sampleEssays.referenceCandidate), desc(sampleEssays.criterionMean))
      .limit(3);

    return {
      promptId,
      source: "dataset",
      items: rows.map((r) => ({
        id: r.id,
        essay: r.essay,
        wordCount: r.wordCount,
        scores: {
          tr: r.trScore ? Number(r.trScore) : null,
          cc: r.ccScore ? Number(r.ccScore) : null,
          lr: r.lrScore ? Number(r.lrScore) : null,
          gra: r.graScore ? Number(r.graScore) : null,
          mean: r.criterionMean ? Number(r.criterionMean) : null,
        },
        referenceCandidate: r.referenceCandidate,
        scoreOrigin: r.scoreOrigin,
        humanVerified: r.humanVerified,
        license: r.license,
      })),
    };
  }
}
