import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { AiTelemetryService } from "../ai-provider/ai-telemetry.service";
import { ShopAiKeyGeminiService } from "../ai-provider/shopaikey-gemini.service";
import { ShopAiKeyError } from "../ai-provider/shopaikey-gemini.types";
import { loadConfig } from "../config/env";
import { TOPIC_REPOSITORY, type ITopicRepository } from "../dataset/topic.repository";
import { DevOrAdminGuard } from "./dev-or-admin.guard";
import { Stage1GradingService, type Stage1GradingMode } from "./stage1-grading.service";

class TestGradeDto {
  @IsString()
  @MinLength(1)
  topicId!: string;

  @IsString()
  @MaxLength(20000)
  essay!: string;

  @IsOptional()
  @IsIn(["local", "quick", "fast", "deep"])
  gradingMode?: Stage1GradingMode;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;

  @IsOptional()
  @IsString()
  model?: string;
}

function toHttpError(err: unknown): never {
  if (err instanceof HttpException) throw err;
  if (err instanceof ShopAiKeyError) {
    const payload = {
      code: err.code,
      message: err.message,
      model: err.options?.model,
      finishReason: err.options?.finishReason,
      retryAfterSeconds: err.retryAfterSeconds,
    };
    switch (err.code) {
      case "MISSING_API_KEY":
      case "NO_ELIGIBLE_MODEL":
      case "MODEL_UNSUPPORTED":
      case "BAD_REQUEST":
        throw new BadRequestException(payload);
      case "AUTH_ERROR":
        throw new HttpException(payload, err.httpStatus ?? HttpStatus.UNAUTHORIZED);
      case "PAYMENT_REQUIRED":
        throw new HttpException(payload, HttpStatus.PAYMENT_REQUIRED);
      case "MODEL_NOT_FOUND":
        throw new HttpException(payload, HttpStatus.NOT_FOUND);
      case "RATE_LIMIT":
        throw new HttpException(payload, HttpStatus.TOO_MANY_REQUESTS);
      case "TIMEOUT":
        throw new HttpException(payload, HttpStatus.GATEWAY_TIMEOUT);
      case "CIRCUIT_OPEN":
      case "PROVIDER_ERROR":
      case "NETWORK_ERROR":
        throw new ServiceUnavailableException(payload);
      default:
        throw new BadGatewayException(payload);
    }
  }
  throw err;
}

@Controller("ai-lab")
@UseGuards(DevOrAdminGuard)
export class AiLabController {
  constructor(
    private readonly geminiService: ShopAiKeyGeminiService,
    private readonly telemetryService: AiTelemetryService,
    @Inject(TOPIC_REPOSITORY) private readonly topicRepository: ITopicRepository,
    private readonly gradingService: Stage1GradingService,
  ) {}

  @Get("status")
  async getStatus() {
    const cfg = loadConfig();
    const datasetMeta = await this.topicRepository.getMeta();
    return {
      environment: cfg.nodeEnv,
      aiTestPageEnabled: cfg.aiTestPageEnabled,
      gradingMaxOutputTokens: cfg.gradingMaxOutputTokens,
      essayMinWords: cfg.essayMinWords,
      essayMaxWords: cfg.essayMaxWords,
      rubricVersion: cfg.rubricVersion,
      promptTemplateVersion: cfg.promptTemplateVersion,
      provider: this.geminiService.getStatus(),
      cacheStats: this.gradingService.getCacheStats(),
      telemetry: this.telemetryService.getSummary(),
      dataset: datasetMeta,
    };
  }

  @Post("test-connection")
  @HttpCode(200)
  async testConnection(@Body() body?: { model?: string }) {
    try {
      const res = await this.geminiService.listModels({
        forceRefresh: true,
        requestedModel: body?.model,
      });
      return {
        ok: true,
        httpStatus: res.httpStatus ?? 200,
        latencyMs: res.latencyMs ?? 0,
        fromCache: res.fromCache,
        fetchedAt: res.fetchedAt,
        totalModels: res.models.length,
        selectionMode: res.selectionMode,
        selectionReason: res.selectionReason,
        selectedModel: res.selectedModel,
        models: res.models,
      };
    } catch (err) {
      toHttpError(err);
    }
  }

  @Get("models")
  async listModels(
    @Query("refresh") refresh?: string,
    @Query("model") model?: string,
  ) {
    try {
      return await this.geminiService.listModels({
        forceRefresh: refresh === "true",
        requestedModel: model,
      });
    } catch (err) {
      toHttpError(err);
    }
  }

  @Get("topics")
  async listTopics(
    @Query("task") task?: string,
    @Query("category") category?: string,
    @Query("level") level?: string,
    @Query("writingType") writingType?: string,
    @Query("search") search?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    return this.topicRepository.listTopics({
      task: task ? Number(task) : undefined,
      category,
      level,
      writingType,
      search,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 18,
    });
  }

  @Get("topics/:id")
  async getTopicDetail(@Param("id") id: string) {
    const topic = await this.topicRepository.getTopicById(id);
    const sampleEssays = await this.topicRepository.getSampleEssaysByPromptId(id, 2);
    return {
      topic,
      sampleEssays,
    };
  }

  @Post("grade")
  @HttpCode(200)
  async grade(@Body() dto: TestGradeDto) {
    return this.gradingService.gradeEssay({
      topicId: dto.topicId,
      essay: dto.essay,
      gradingMode: dto.gradingMode,
      idempotencyKey: dto.idempotencyKey,
      model: dto.model,
    });
  }
}
