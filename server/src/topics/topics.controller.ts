import { Controller, Get, Param, Query, Req, UseGuards } from "@nestjs/common";
import { OptionalAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import type { PromptSourceType } from "../dataset/local-dataset.service";
import { TopicsService } from "./topics.service";

@Controller("topics")
@UseGuards(OptionalAuthGuard)
export class TopicsController {
  constructor(private readonly topicsService: TopicsService) {}

  @Get("meta")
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
  getOne(@Param("id") id: string, @Req() req: AuthenticatedRequest) {
    return this.topicsService.getTopicById(id, req.user?.id);
  }

  @Get(":id/samples")
  getSamples(@Param("id") id: string) {
    return this.topicsService.getDatasetSamples(id);
  }
}
