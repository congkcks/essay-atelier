import { timed } from "../performance";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { DatabaseService } from "../db/database.service";
import {
  LocalDatasetService,
  type NormalizedWritingPrompt,
  type PromptSourceType,
} from "../dataset/local-dataset.service";
import { bookmarks, drafts, submissions, writingPrompts } from "../db/schema";

export interface TopicQueryFilter {
  exam?: "IELTS" | "GENERAL_ENGLISH";
  task?: number;
  examModule?: string;
  questionType?: string;
  cefrLevel?: string;
  topic?: string;
  sourceType?: PromptSourceType;
  year?: number;
  search?: string;
  sort?: "default" | "min_words_asc" | "min_words_desc" | "title";
  status?: "completed" | "in_progress" | "unattempted" | "bookmarked";
  page?: number;
  limit?: number;
  userId?: string;
}

@Injectable()
export class TopicsService {
  private readonly logger = new Logger(TopicsService.name);
  private bookmarksTableAvailable: boolean | null = null;
  private readonly syncedPromptCache = new Map<string, typeof writingPrompts.$inferSelect>();

  constructor(
    private readonly dbService: DatabaseService,
    private readonly localDataset: LocalDatasetService,
  ) {}

  invalidateMetaCache() {
    // Local dataset index is static in memory; kept for AdminModule compatibility
  }

  private async hasBookmarksTable(): Promise<boolean> {
    if (!this.dbService.isConfigured) return false;
    if (this.bookmarksTableAvailable !== null) return this.bookmarksTableAvailable;
    try {
      const res = await this.dbService.db.execute(
        sql`SELECT to_regclass('public.bookmarks') IS NOT NULL AS exists`,
      );
      const row = res[0] as { exists?: boolean } | undefined;
      this.bookmarksTableAvailable = Boolean(row?.exists);
    } catch {
      this.bookmarksTableAvailable = false;
    }
    return this.bookmarksTableAvailable;
  }

  /**
   * Resolves a prompt strictly from LocalDatasetService (777 prompts, 0 DB writes) or builds
   * a lightweight custom prompt metadata object for Free Writing without bloating PostgreSQL.
   */
  async ensurePromptInDb(
    promptId: string,
    customPrompt?: {
      title?: string;
      prompt: string;
      task?: number;
      examModule?: string;
      questionType?: string;
      topic?: string;
      minWords?: number;
    },
  ): Promise<typeof writingPrompts.$inferSelect | NormalizedWritingPrompt> {
    let local: NormalizedWritingPrompt | null = null;
    try {
      local = await this.localDataset.getTopicById(promptId);
    } catch {
      local = null;
    }

    if (local) {
      return {
        ...local,
        topic: local.category,
        cefrLevel: local.level ?? "B2",
        difficulty: "standard",
        synthetic: local.sourceType !== "verified_exam",
        version: 1,
      } as unknown as typeof writingPrompts.$inferSelect;
    }

    if (customPrompt) {
      const task = customPrompt.task ?? 2;
      return {
        id: promptId,
        task,
        examModule: customPrompt.examModule || "academic_or_general",
        topic: customPrompt.topic || "free-writing",
        questionType: customPrompt.questionType || "free",
        cefrLevel: "B2",
        difficulty: "standard",
        prompt: customPrompt.prompt,
        minWords: customPrompt.minWords ?? (task === 1 ? 150 : 250),
        timeLimitMinutes: task === 1 ? 20 : 40,
        figure: null,
        bulletPoints: null,
        register: null,
        hintVi: null,
        version: 1,
        sourceId: "user-custom",
        license: "user-content",
        synthetic: true,
        isPublished: false,
        createdAt: new Date(),
      };
    }

    if (!this.dbService.isConfigured) {
      throw new NotFoundException("Không tìm thấy đề bài.");
    }

    if (this.syncedPromptCache.has(promptId)) {
      return this.syncedPromptCache.get(promptId)!;
    }

    const [existing] = await this.dbService.db
      .select()
      .from(writingPrompts)
      .where(eq(writingPrompts.id, promptId))
      .limit(1);
    if (!existing) throw new NotFoundException("Không tìm thấy đề bài.");
    this.syncedPromptCache.set(promptId, existing);
    return existing;
  }

  async preview(id: string) {
    return this.formatTopicItem(await timed("dataset", () => this.localDataset.getTopicById(id)));
  }

  async getMeta() {
    return this.localDataset.getMeta();
  }

  async getDailyChallenge() {
    return this.localDataset.getDailyChallenge();
  }

  async getRandomTopic(filter: TopicQueryFilter) {
    const item = await this.localDataset.getRandomTopic({
      exam: filter.exam,
      task: filter.task,
      examModule: filter.examModule,
      questionType: filter.questionType,
      category: filter.topic,
      level: filter.cefrLevel,
      sourceType: filter.sourceType,
      search: filter.search,
    });
    return this.formatTopicItem(item);
  }

  private formatTopicItem(item: NormalizedWritingPrompt) {
    return {
      id: item.id,
      title: item.title,
      exam: item.exam,
      task: item.task,
      examModule: item.examModule,
      topic: item.category,
      questionType: item.questionType,
      cefrLevel: item.levelLabel,
      difficulty: item.sourceType === "verified_exam" ? "verified" : "practice",
      prompt: item.prompt,
      minWords: item.minWords,
      timeLimitMinutes: item.timeLimitMinutes,
      figure: item.figure,
      bulletPoints: item.bulletPoints,
      register: item.register,
      hintVi: item.hintVi,
      guidance: item.guidance,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      sourceType: item.sourceType,
      verifiedYear: item.verifiedYear,
      license: item.license,
      tags: item.tags,
      synthetic: item.sourceType !== "verified_exam",
      sampleCount: 0,
      isBookmarked: false,
      userProgress: null as {
        completedCount: number;
        bestBand: number | null;
        hasDraft: boolean;
        draftWords: number;
      } | null,
    };
  }

  async listTopics(filter: TopicQueryFilter) {
    let onlyIds: Set<string> | undefined;
    let excludeIds: Set<string> | undefined;

    if (filter.userId && filter.status && this.dbService.isConfigured) {
      const db = this.dbService.db;
      try {
        if (filter.status === "completed") {
          const rows = await db
            .selectDistinct({ promptId: submissions.promptId })
            .from(submissions)
            .where(and(eq(submissions.userId, filter.userId), eq(submissions.status, "completed")));
          onlyIds = new Set(rows.map((r) => r.promptId));
        } else if (filter.status === "in_progress") {
          const rows = await db
            .selectDistinct({ promptId: drafts.promptId })
            .from(drafts)
            .where(and(eq(drafts.userId, filter.userId), sql`length(trim(${drafts.content})) > 0`));
          onlyIds = new Set(rows.map((r) => r.promptId));
        } else if (filter.status === "unattempted") {
          const rows = await db
            .selectDistinct({ promptId: submissions.promptId })
            .from(submissions)
            .where(eq(submissions.userId, filter.userId));
          excludeIds = new Set(rows.map((r) => r.promptId));
        } else if (filter.status === "bookmarked" && (await this.hasBookmarksTable())) {
          const rows = await db
            .select({ promptId: bookmarks.promptId })
            .from(bookmarks)
            .where(eq(bookmarks.userId, filter.userId));
          onlyIds = new Set(rows.map((r) => r.promptId));
        }
      } catch (err) {
        this.logger.warn(`Failed to apply user status filter: ${String(err)}`);
      }
    }

    const local = await timed("dataset", () =>
      this.localDataset.listTopics({
        exam: filter.exam,
        task: filter.task,
        examModule: filter.examModule,
        questionType: filter.questionType,
        category: filter.topic,
        level: filter.cefrLevel,
        sourceType: filter.sourceType,
        year: filter.year,
        search: filter.search,
        sort: filter.sort,
        onlyIds,
        excludeIds,
        page: filter.page,
        limit: filter.limit,
      }),
    );

    const items = local.items.map((item) => this.formatTopicItem(item));

    if (filter.userId) {
      const progress = await this.progress(
        filter.userId,
        items.map((item) => item.id),
      );
      items.forEach((item, index) => Object.assign(item, progress[index]));
    }
    return { items, pagination: local.pagination };
  }

  async progress(userId: string, promptIds: string[]) {
    if (userId && promptIds.length > 0 && this.dbService.isConfigured) {
      const db = this.dbService.db;

      const userStatusMap = new Map<
        string,
        { completedCount: number; bestBand: number | null; hasDraft: boolean; draftWords: number }
      >();
      const bookmarkedSet = new Set<string>();

      try {
        const [subStats, draftStats, bmRows] = await Promise.all([
          db
            .select({
              promptId: submissions.promptId,
              completedCount: sql<number>`count(*) filter (where ${submissions.status} = 'completed')::int`,
              bestBand: sql<string | null>`max(${submissions.overallBand})`,
            })
            .from(submissions)
            .where(and(eq(submissions.userId, userId), inArray(submissions.promptId, promptIds)))
            .groupBy(submissions.promptId),
          db
            .select({
              promptId: drafts.promptId,
              wordCount: drafts.wordCount,
            })
            .from(drafts)
            .where(and(eq(drafts.userId, userId), inArray(drafts.promptId, promptIds))),
          (await this.hasBookmarksTable())
            ? db
                .select({ promptId: bookmarks.promptId })
                .from(bookmarks)
                .where(and(eq(bookmarks.userId, userId), inArray(bookmarks.promptId, promptIds)))
            : Promise.resolve([]),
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
        for (const bm of bmRows) bookmarkedSet.add(bm.promptId);

        return promptIds.map((id) => ({
          id,
          userProgress: userStatusMap.get(id) ?? null,
          isBookmarked: bookmarkedSet.has(id),
        }));
      } catch (err) {
        this.logger.warn(`Failed to enrich topic user progress: ${String(err)}`);
      }
    }

    return [];
  }

  async getTopicById(id: string, userId?: string, includeExtras = true) {
    let formatted: ReturnType<TopicsService["formatTopicItem"]>;
    try {
      const local = await timed("dataset", () => this.localDataset.getTopicById(id));
      formatted = this.formatTopicItem(local);
    } catch {
      if (!this.dbService.isConfigured) {
        throw new NotFoundException("Không tìm thấy đề bài.");
      }
      const [dbPrompt] = await this.dbService.db
        .select()
        .from(writingPrompts)
        .where(eq(writingPrompts.id, id))
        .limit(1);
      if (!dbPrompt) throw new NotFoundException("Không tìm thấy đề bài.");
      formatted = {
        id: dbPrompt.id,
        title: `Task ${dbPrompt.task} — ${dbPrompt.topic}`,
        exam: dbPrompt.examModule === "general_english" ? "GENERAL_ENGLISH" : "IELTS",
        task: dbPrompt.task,
        examModule: dbPrompt.examModule,
        topic: dbPrompt.topic,
        questionType: dbPrompt.questionType,
        cefrLevel: dbPrompt.cefrLevel,
        difficulty: dbPrompt.difficulty,
        prompt: dbPrompt.prompt,
        minWords: dbPrompt.minWords,
        timeLimitMinutes: dbPrompt.timeLimitMinutes,
        figure: (dbPrompt.figure as Record<string, unknown> | null) ?? null,
        bulletPoints: (dbPrompt.bulletPoints as string[] | null) ?? null,
        register: dbPrompt.register,
        hintVi: dbPrompt.hintVi,
        guidance: null,
        sourceId: dbPrompt.sourceId,
        sourceName: dbPrompt.sourceId,
        sourceType: dbPrompt.synthetic ? "synthetic_practice" : "verified_exam",
        verifiedYear: null,
        license: dbPrompt.license,
        tags: [dbPrompt.topic, dbPrompt.questionType],
        synthetic: dbPrompt.synthetic,
        sampleCount: 0,
        isBookmarked: false,
        userProgress: null,
      };
    }

    let draft: typeof drafts.$inferSelect | null = null;
    let isBookmarked = false;
    if (userId && this.dbService.isConfigured) {
      try {
        const [d] = await this.dbService.db
          .select()
          .from(drafts)
          .where(and(eq(drafts.userId, userId), eq(drafts.promptId, id)))
          .limit(1);
        draft = d ?? null;

        if (includeExtras && (await this.hasBookmarksTable())) {
          const [bm] = await this.dbService.db
            .select({ id: bookmarks.id })
            .from(bookmarks)
            .where(and(eq(bookmarks.userId, userId), eq(bookmarks.promptId, id)))
            .limit(1);
          isBookmarked = Boolean(bm);
        }
      } catch {
        // Ignore DB enrichment failure if tables are partially initialized
      }
    }

    const samples = includeExtras
      ? await this.localDataset.getSampleEssaysByPromptId(id, 3)
      : undefined;
    return {
      ...formatted,
      sampleCount: samples?.length,
      isBookmarked: includeExtras ? isBookmarked : undefined,
      draft,
    };
  }

  async getDatasetSamples(promptId: string) {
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
}
