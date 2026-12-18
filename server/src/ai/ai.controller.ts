import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { DevOrAdminGuard } from "../ai-lab/dev-or-admin.guard";
import { AiService } from "./ai.service";

class ChatHistoryItemDto {
  @IsIn(["user", "model"])
  role!: "user" | "model";

  @IsString()
  @MaxLength(4000)
  text!: string;
}

class AiChatDto {
  @IsString()
  @MaxLength(15000)
  message!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  model?: string;

  @IsOptional()
  @IsIn(["single", "conversation"])
  mode?: "single" | "conversation";

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => ChatHistoryItemDto)
  history?: ChatHistoryItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(128)
  topicId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(2)
  temperature?: number;

  @IsOptional()
  @IsNumber()
  @Min(32)
  @Max(2048)
  maxOutputTokens?: number;

  @IsOptional()
  @IsBoolean()
  includeDebug?: boolean;
}

class AiTestDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  model?: string;

  @IsOptional()
  @IsBoolean()
  ping?: boolean;
}

@Controller("ai")
@UseGuards(DevOrAdminGuard)
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Get("status")
  getStatus() {
    return this.aiService.getStatus();
  }

  @Get("models")
  listModels(@Query("refresh") refresh?: string, @Query("model") model?: string) {
    return this.aiService.listModels({
      forceRefresh: refresh === "true",
      model,
    });
  }

  @Post("test")
  @HttpCode(200)
  testConnection(@Body() dto?: AiTestDto) {
    return this.aiService.testConnection({
      model: dto?.model,
      ping: dto?.ping,
    });
  }

  @Post("chat")
  @HttpCode(200)
  chat(@Body() dto: AiChatDto) {
    return this.aiService.chat({
      message: dto.message,
      model: dto.model,
      mode: dto.mode,
      history: dto.history,
      topicId: dto.topicId,
      temperature: dto.temperature,
      maxOutputTokens: dto.maxOutputTokens,
      includeDebug: dto.includeDebug,
    });
  }
}
