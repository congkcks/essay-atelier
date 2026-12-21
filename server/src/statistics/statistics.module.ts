import {
  Controller,
  Get,
  Injectable,
  Module,
  Optional,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { timed } from "../performance";
import { loadConfig } from "../config/env";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { JwtAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { LocalDatasetService } from "../dataset/local-dataset.service";
import { DatabaseService } from "../db/database.service";
import { drafts, submissions, writingPrompts } from "../db/schema";
import { QuotaService } from "../quota/quota.module";

export function computeStudyStreakDays(datesUtc: string[]): number {
  if (datesUtc.length === 0) return 0;
  const uniqueDays = Array.from(new Set(datesUtc)).sort().reverse();
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  if (uniqueDays[0] !== today && uniqueDays[0] !== yesterday) {
    return 0;
  }

  let streak = 1;
  let prev = new Date(`${uniqueDays[0]}T00:00:00Z`).getTime();
  for (let i = 1; i < uniqueDays.length; i++) {
    const cur = new Date(`${uniqueDays[i]}T00:00:00Z`).getTime();
    if (prev - cur === 86400000) {
      streak++;
      prev = cur;
    } else {
      break;
    }
  }
  return streak;
}

@Injectable()
export class StatisticsService {
  // Both dashboard endpoints need this result. Never retain it after settlement.
  private readonly pending = new Map<string, ReturnType<StatisticsService["loadOverview"]>>();
  // Each overview submits five reads at once. Admit small batches before
  // the driver queue so incoming auth queries can still make progress.
  private readonly batchLimit = Math.max(1, Math.floor(loadConfig().dbPoolMax / 2));
  private active = 0;
  private readonly waiting = new Set<() => void>();
  constructor(
    private readonly dbService: DatabaseService,
    private readonly quotaService: QuotaService,
    @Optional() private readonly localDataset?: LocalDatasetService,
  ) {}

  getUserOverview(userId: string) {
    const existing = this.pending.get(userId);
    if (existing) return existing;
    const work = this.runOverview(userId).finally(() => this.pending.delete(userId));
    this.pending.set(userId, work);
    return work;
  }

  private async runOverview(userId: string) {
    if (this.active < this.batchLimit) {
      this.active++;
    } else {
      await timed(
        "overview_wait",
        () =>
          new Promise<void>((resolve, reject) => {
            const admit = () => {
              clearTimeout(timer);
              resolve();
            };
            const timer = setTimeout(() => {
              this.waiting.delete(admit);
              reject(new ServiceUnavailableException());
            }, 10000);
            this.waiting.add(admit);
          }),
      );
    }
    try {
      return await this.loadOverview(userId);
    } finally {
      const next = this.waiting.values().next().value;
      if (next) {
        this.waiting.delete(next);
        next();
      } else {
        this.active--;
      }
    }
  }

  private async loadOverview(userId: string) {
    if (!this.dbService.isConfigured) {
      return {
        summary: {
          totalSubmissions: 0,
          completedEssays: 0,
          totalWords: 0,
          avgBand: null,
          bestBand: null,
          streakDays: 0,
        },
        criterionAverages: { tr: null, cc: null, lr: null, gra: null },
        weakestCriterion: null,
        errorBreakdown: [
          { code: "G", label: "Ngữ pháp", count: 0 },
          { code: "V", label: "Từ vựng", count: 0 },
          { code: "C", label: "Mạch lạc", count: 0 },
          { code: "T", label: "Cấu trúc & Đề bài", count: 0 },
        ],
        scoreHistory: [],
        activeDrafts: [],
        quota: { limit: 15, used: 0, remaining: 15 },
      };
    }
    const db = this.dbService.db;

    const [aggRows, recentGraded, dayRows, draftRows, quota] = await Promise.all([
      db
        .select({
          totalSubmissions: sql<number>`count(*)::int`,
          completedEssays: sql<number>`count(*) filter (where ${submissions.status} = 'completed')::int`,
          totalWords: sql<number>`coalesce(sum(${submissions.wordCount}), 0)::int`,
          avgBand: sql<string | null>`round(avg(${submissions.overallBand}), 1)`,
          bestBand: sql<string | null>`max(${submissions.overallBand})`,
          avgTr: sql<string | null>`round(avg(${submissions.taskScore}), 1)`,
          avgCc: sql<string | null>`round(avg(${submissions.coherenceScore}), 1)`,
          avgLr: sql<string | null>`round(avg(${submissions.lexicalScore}), 1)`,
          avgGra: sql<string | null>`round(avg(${submissions.grammarScore}), 1)`,
        })
        .from(submissions)
        .where(eq(submissions.userId, userId)),

      db
        .select({
          id: submissions.id,
          promptId: submissions.promptId,
          customPrompt: submissions.customPrompt,
          topic: writingPrompts.topic,
          task: writingPrompts.task,
          overallBand: submissions.overallBand,
          taskScore: submissions.taskScore,
          coherenceScore: submissions.coherenceScore,
          lexicalScore: submissions.lexicalScore,
          grammarScore: submissions.grammarScore,
          wordCount: submissions.wordCount,
          aiFeedback: submissions.aiFeedback,
          localAnalysis: submissions.localAnalysis,
          createdAt: submissions.createdAt,
        })
        .from(submissions)
        .leftJoin(writingPrompts, eq(submissions.promptId, writingPrompts.id))
        .where(and(eq(submissions.userId, userId), isNotNull(submissions.overallBand)))
        .orderBy(desc(submissions.createdAt))
        .limit(15),

      db
        .selectDistinct({
          day: sql<string>`to_char(${submissions.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
        })
        .from(submissions)
        .where(eq(submissions.userId, userId))
        .orderBy(desc(sql`to_char(${submissions.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`))
        .limit(60),

      db
        .select({
          promptId: drafts.promptId,
          wordCount: drafts.wordCount,
          updatedAt: drafts.updatedAt,
          topic: writingPrompts.topic,
          task: writingPrompts.task,
        })
        .from(drafts)
        .leftJoin(writingPrompts, eq(drafts.promptId, writingPrompts.id))
        .where(and(eq(drafts.userId, userId), sql`length(trim(${drafts.content})) > 0`))
        .orderBy(desc(drafts.updatedAt))
        .limit(3),

      this.quotaService.getUserQuotaSnapshot(userId),
    ]);

    const agg = aggRows[0];
    const errorCounts: Record<string, number> = { G: 0, V: 0, C: 0, T: 0 };

    for (const sub of recentGraded) {
      const fb = sub.aiFeedback as { errors?: Array<{ code?: string }> } | null;
      if (Array.isArray(fb?.errors)) {
        for (const e of fb.errors) {
          if (e.code && errorCounts[e.code] !== undefined) {
            errorCounts[e.code]!++;
          }
        }
      }
      const loc = sub.localAnalysis as { issues?: Array<{ code?: string }> } | null;
      if (Array.isArray(loc?.issues)) {
        for (const e of loc.issues) {
          if (e.code && errorCounts[e.code] !== undefined) {
            errorCounts[e.code]!++;
          }
        }
      }
    }

    const criterionAverages = {
      tr: agg?.avgTr ? Number(agg.avgTr) : null,
      cc: agg?.avgCc ? Number(agg.avgCc) : null,
      lr: agg?.avgLr ? Number(agg.avgLr) : null,
      gra: agg?.avgGra ? Number(agg.avgGra) : null,
    };

    // Identify weakest criterion cleanly in backend
    const validCriteria = Object.entries(criterionAverages).filter(
      (entry): entry is [string, number] => entry[1] !== null,
    );
    validCriteria.sort((a, b) => a[1] - b[1]);
    const weakestCriterion = validCriteria[0]?.[0] ?? null;

    const scoreHistory = await Promise.all(
      [...recentGraded].reverse().map(async (r) => {
        const local = this.localDataset
          ? await this.localDataset.getTopicById(r.promptId).catch(() => null)
          : null;
        const custom = (r.customPrompt ?? null) as {
          title?: string;
          topic?: string;
          task?: number;
        } | null;
        return {
          id: r.id,
          date: r.createdAt.toISOString().slice(0, 10),
          topic:
            local?.title ??
            local?.category ??
            custom?.title ??
            custom?.topic ??
            r.topic ??
            "Free Writing",
          task: local?.task ?? custom?.task ?? r.task ?? 2,
          overallBand: r.overallBand ? Number(r.overallBand) : 0,
        };
      }),
    );

    const activeDrafts = await Promise.all(
      draftRows.map(async (d) => {
        const local = this.localDataset
          ? await this.localDataset.getTopicById(d.promptId).catch(() => null)
          : null;
        return {
          ...d,
          topic: local?.title ?? local?.category ?? d.topic ?? "Free Writing",
          task: local?.task ?? d.task ?? 2,
        };
      }),
    );

    return {
      summary: {
        totalSubmissions: agg?.totalSubmissions ?? 0,
        completedEssays: agg?.completedEssays ?? 0,
        totalWords: agg?.totalWords ?? 0,
        avgBand: agg?.avgBand ? Number(agg.avgBand) : null,
        bestBand: agg?.bestBand ? Number(agg.bestBand) : null,
        streakDays: computeStudyStreakDays(dayRows.map((d) => d.day)),
      },
      criterionAverages,
      weakestCriterion,
      errorBreakdown: [
        { code: "G", label: "Ngữ pháp", count: errorCounts["G"] ?? 0 },
        { code: "V", label: "Từ vựng", count: errorCounts["V"] ?? 0 },
        { code: "C", label: "Mạch lạc", count: errorCounts["C"] ?? 0 },
        { code: "T", label: "Cấu trúc & Đề bài", count: errorCounts["T"] ?? 0 },
      ],
      scoreHistory,
      activeDrafts,
      quota,
    };
  }
}

@Controller("statistics")
@UseGuards(JwtAuthGuard)
export class StatisticsController {
  constructor(private readonly statisticsService: StatisticsService) {}

  @Get("overview")
  overview(@Req() req: AuthenticatedRequest) {
    return this.statisticsService.getUserOverview(req.user!.id);
  }
}

@Module({
  controllers: [StatisticsController],
  providers: [StatisticsService],
  exports: [StatisticsService],
})
export class StatisticsModule {}
