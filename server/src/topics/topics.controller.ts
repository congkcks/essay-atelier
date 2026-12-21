import { timed } from "../performance";
import { Controller, Header, Get, Param, Query, Req, UseGuards } from "@nestjs/common";
import { JwtAuthGuard, OptionalAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import type { PromptSourceType } from "../dataset/local-dataset.service";
import { type TopicQueryFilter, TopicsService } from "./topics.service";

@Controller("topics")
export class TopicsController {
  constructor(private readonly topicsService: TopicsService) {}

  @Get("cards")
  @Header("Cache-Control", "public, no-cache")
  async cards(@Query() q: Record<string, string>) {
    const { task, examModule, questionType, cefrLevel, topic, search, page, limit } = q;
    const result = await this.topicsService.listTopics({
      task: task ? Number(task) : undefined,
      examModule,
      questionType,
      cefrLevel,
      topic,
      search,
      sourceType: q.sourceType as PromptSourceType,
      sort: q.sort as TopicQueryFilter["sort"],
      page: Number(page) || 1,
      limit: Number(limit) || 24,
    });
    return {
      ...result,
      items: result.items.map(
        ({
          id,
          title,
          task,
          topic,
          questionType,
          sourceType,
          verifiedYear,
          cefrLevel,
          prompt,
          timeLimitMinutes,
          minWords,
        }) => ({
          id,
          title,
          task,
          topic,
          questionType,
          sourceType,
          verifiedYear,
          cefrLevel,
          prompt: prompt.slice(0, 300),
          timeLimitMinutes,
          minWords,
        }),
      ),
    };
  }

  @Get("preview/:id")
  @Header("Cache-Control", "public, no-cache")
  preview(@Param("id") id: string) {
    return this.topicsService.preview(id);
  }

  @Get("progress")
  @UseGuards(JwtAuthGuard)
  progress(@Req() req: AuthenticatedRequest, @Query("ids") ids: string) {
    return timed("db_progress", () =>
      this.topicsService.progress(
        req.user!.id,
        typeof ids === "string" ? ids.split(",").slice(0, 50) : [],
      ),
    );
  }

  @Get("meta")
  @Header("Cache-Control", "public, no-cache")
  getMeta() {
    return this.topicsService.getMeta();
  }

  @Get("daily")
  getDaily() {
    return this.topicsService.getDailyChallenge();
  }

  @Get("random")
  getRandom(
    @Query("exam") exam?: "IELTS" | "GENERAL_ENGLISH",
    @Query("task") task?: string,
    @Query("examModule") examModule?: string,
    @Query("questionType") questionType?: string,
    @Query("cefrLevel") cefrLevel?: string,
    @Query("topic") topic?: string,
    @Query("sourceType") sourceType?: PromptSourceType,
    @Query("search") search?: string,
  ) {
    return this.topicsService.getRandomTopic({
      exam,
      task: task !== undefined && task !== "" ? Number(task) : undefined,
      examModule,
      questionType,
      cefrLevel,
      topic,
      sourceType,
      search,
    });
  }

  @Get()
  @UseGuards(OptionalAuthGuard)
  list(
    @Req() req: AuthenticatedRequest,
    @Query("exam") exam?: "IELTS" | "GENERAL_ENGLISH",
    @Query("task") task?: string,
    @Query("examModule") examModule?: string,
    @Query("questionType") questionType?: string,
    @Query("cefrLevel") cefrLevel?: string,
    @Query("topic") topic?: string,
    @Query("sourceType") sourceType?: PromptSourceType,
    @Query("year") year?: string,
    @Query("sort") sort?: "default" | "min_words_asc" | "min_words_desc" | "title",
    @Query("search") search?: string,
    @Query("status") status?: "completed" | "in_progress" | "unattempted" | "bookmarked",
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.topicsService.listTopics({
      exam,
      task: task !== undefined && task !== "" ? Number(task) : undefined,
      examModule,
      questionType,
      cefrLevel,
      topic,
      sourceType,
      year: year ? Number(year) : undefined,
      sort,
      search,
      status,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 18,
      userId: req.user?.id,
    });
  }

  @Get(":id")
  @UseGuards(OptionalAuthGuard)
  getOne(@Query("view") view: string, @Param("id") id: string, @Req() req: AuthenticatedRequest) {
    return this.topicsService.getTopicById(id, req.user?.id, view !== "editor");
  }

  @Get(":id/samples")
  getSamples(@Param("id") id: string) {
    return this.topicsService.getDatasetSamples(id);
  }
}
