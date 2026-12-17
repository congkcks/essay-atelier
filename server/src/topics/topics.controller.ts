import { Controller, Get, Param, Query, Req, UseGuards } from "@nestjs/common";
import { OptionalAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { TopicsService } from "./topics.service";

@Controller("topics")
@UseGuards(OptionalAuthGuard)
export class TopicsController {
  constructor(private readonly topicsService: TopicsService) {}

  @Get("meta")
  getMeta() {
    return this.topicsService.getMeta();
  }

  @Get()
  list(
    @Req() req: AuthenticatedRequest,
    @Query("task") task?: string,
    @Query("examModule") examModule?: string,
    @Query("questionType") questionType?: string,
    @Query("cefrLevel") cefrLevel?: string,
    @Query("difficulty") difficulty?: string,
    @Query("topic") topic?: string,
    @Query("search") search?: string,
    @Query("status") status?: "completed" | "in_progress" | "unattempted",
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.topicsService.listTopics({
      task: task ? Number(task) : undefined,
      examModule,
      questionType,
      cefrLevel,
      difficulty,
      topic,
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
