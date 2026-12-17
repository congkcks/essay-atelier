import { Controller, Get, Injectable, Module, Req, UseGuards } from "@nestjs/common";
import { and, asc, eq, sql } from "drizzle-orm";
import { OptionalAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { DatabaseService } from "../db/database.service";
import { DatasetModule } from "../dataset/dataset.module";
import { LocalDatasetService } from "../dataset/local-dataset.service";
import { errorPatterns, users, writingPrompts } from "../db/schema";
import { StatisticsModule, StatisticsService } from "../statistics/statistics.module";

@Injectable()
export class RecommendationsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly statisticsService: StatisticsService,
    private readonly localDataset: LocalDatasetService,
  ) {}

  async getRecommendations(userId?: string) {
    if (!this.dbService.isConfigured) {
      const local = await this.localDataset.listTopics({ page: 1, limit: 4 });
      return {
        recommendedPrompts: local.items.map((item) => ({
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
        })),
        focusErrorGroup: "G",
        recommendedDrills: [],
      };
    }
    const db = this.dbService.db;
    let cefrLevel = "B2";
    let weakestErrorGroup = "G";

    if (userId) {
      const [userRow] = await db
        .select({ cefrLevel: users.cefrLevel })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (userRow?.cefrLevel) cefrLevel = userRow.cefrLevel;

      const stats = await this.statisticsService.getUserOverview(userId);
      const sortedErrors = [...stats.errorBreakdown].sort((a, b) => b.count - a.count);
      if ((sortedErrors[0]?.count ?? 0) > 0) {
        weakestErrorGroup = sortedErrors[0]!.code;
      }
    }

    // Recommend unattempted prompts first if authenticated, else popular foundation/standard prompts
    const prompts = await db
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
      })
      .from(writingPrompts)
      .where(
        and(
          eq(writingPrompts.isPublished, true),
          userId
            ? sql`not exists (select 1 from public.submissions s where s.prompt_id = ${writingPrompts.id} and s.user_id = ${userId} and s.status = 'completed')`
            : undefined,
        ),
      )
      .orderBy(
        sql`case when ${writingPrompts.cefrLevel} = ${cefrLevel} then 0 else 1 end`,
        asc(writingPrompts.task),
        asc(writingPrompts.id),
      )
      .limit(4);

    // Recommend targeted error patterns from dataset matching weakest group
    const drills = await db
      .select()
      .from(errorPatterns)
      .where(
        and(
          eq(errorPatterns.errorGroup, weakestErrorGroup),
          sql`${errorPatterns.explanationVi} is not null`,
        ),
      )
      .limit(4);

    return {
      recommendedPrompts: prompts,
      focusErrorGroup: weakestErrorGroup,
      recommendedDrills: drills,
    };
  }
}

@Controller("recommendations")
@UseGuards(OptionalAuthGuard)
export class RecommendationsController {
  constructor(private readonly recService: RecommendationsService) {}

  @Get()
  getForUser(@Req() req: AuthenticatedRequest) {
    return this.recService.getRecommendations(req.user?.id);
  }
}

@Module({
  imports: [StatisticsModule, DatasetModule],
  controllers: [RecommendationsController],
  providers: [RecommendationsService],
  exports: [RecommendationsService],
})
export class RecommendationsModule {}
