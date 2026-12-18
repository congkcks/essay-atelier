import { Body, Controller, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { OptionalAuthGuard, type AuthenticatedRequest } from "../auth/auth.guard";
import { WritingToolsService } from "./writing-tools.service";

class GrammarCheckDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  text!: string;

  @IsOptional()
  @IsIn(["grammar", "spelling", "rewrite", "explain"])
  mode?: "grammar" | "spelling" | "rewrite" | "explain";

  @IsOptional()
  @IsBoolean()
  useAi?: boolean;
}

class ParaphraseDto {
  @IsString()
  @MinLength(5)
  @MaxLength(1500)
  text!: string;

  @IsOptional()
  @IsIn(["academic", "formal", "clear"])
  tone?: "academic" | "formal" | "clear";
}

class VocabularyDto {
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  text!: string;

  @IsOptional()
  @IsNumber()
  @Min(5)
  @Max(9)
  targetBand?: number;
}

class SentenceDto {
  @IsString()
  @MinLength(5)
  @MaxLength(1200)
  text!: string;
}

class OutlineDto {
  @IsString()
  @MinLength(10)
  @MaxLength(1200)
  topic!: string;

  @IsOptional()
  @IsIn([1, 2])
  task?: 1 | 2;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  questionType?: string;
}

@Controller("tools")
@UseGuards(OptionalAuthGuard)
export class WritingToolsController {
  constructor(private readonly toolsService: WritingToolsService) {}

  @Post("grammar-check")
  @HttpCode(200)
  grammarCheck(@Req() req: AuthenticatedRequest, @Body() dto: GrammarCheckDto) {
    return this.toolsService.grammarCheck({
      text: dto.text,
      mode: dto.mode,
      useAi: dto.useAi,
      userId: req.user?.id,
    });
  }

  @Post("paraphrase")
  @HttpCode(200)
  paraphrase(@Req() req: AuthenticatedRequest, @Body() dto: ParaphraseDto) {
    return this.toolsService.paraphrase({
      text: dto.text,
      tone: dto.tone,
      userId: req.user?.id,
    });
  }

  @Post("vocabulary")
  @HttpCode(200)
  vocabulary(@Req() req: AuthenticatedRequest, @Body() dto: VocabularyDto) {
    return this.toolsService.improveVocabulary({
      text: dto.text,
      targetBand: dto.targetBand,
      userId: req.user?.id,
    });
  }

  @Post("sentence")
  @HttpCode(200)
  sentence(@Req() req: AuthenticatedRequest, @Body() dto: SentenceDto) {
    return this.toolsService.improveSentence({
      text: dto.text,
      userId: req.user?.id,
    });
  }

  @Post("outline")
  @HttpCode(200)
  outline(@Req() req: AuthenticatedRequest, @Body() dto: OutlineDto) {
    return this.toolsService.generateOutline({
      topic: dto.topic,
      task: dto.task,
      questionType: dto.questionType,
      userId: req.user?.id,
    });
  }
}
