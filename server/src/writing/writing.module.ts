import { Body, Controller, Get, Injectable, Module, Post } from "@nestjs/common";
import { IsString, MaxLength } from "class-validator";
import { sql } from "drizzle-orm";
import { DatabaseService } from "../db/database.service";
import { errorPatterns } from "../db/schema";
import { loadConfig } from "../config/env";
import { runLocalAnalysis, type DatasetErrorPatternRef } from "./local-analyzer";

class LocalAnalyzeDto {
  @IsString()
  @MaxLength(30000)
  content!: string;
}

@Injectable()
export class WritingService {
  private patternCache: { expiresAt: number; items: DatasetErrorPatternRef[] } | null = null;

  constructor(private readonly dbService: DatabaseService) {}

  async getDatasetPatterns(): Promise<DatasetErrorPatternRef[]> {
    if (this.patternCache && Date.now() < this.patternCache.expiresAt) {
      return this.patternCache.items;
    }
    if (!this.dbService.isConfigured) return [];

    // Load compact high-signal phrase patterns (<= 60 chars) for fast local matching
    const rows = await this.dbService.db
      .select({
        id: errorPatterns.id,
        incorrect: errorPatterns.incorrect,
        correct: errorPatterns.correct,
        normalizedIncorrect: errorPatterns.normalizedIncorrect,
        category: errorPatterns.category,
        errorGroup: errorPatterns.errorGroup,
        explanationVi: errorPatterns.explanationVi,
        explanationEn: errorPatterns.explanationEn,
      })
      .from(errorPatterns)
      .where(sql`length(${errorPatterns.incorrect}) between 6 and 70`)
      .limit(400);

    this.patternCache = { expiresAt: Date.now() + 10 * 60 * 1000, items: rows };
    return rows;
  }

  async analyzeLocal(content: string) {
    const patterns = await this.getDatasetPatterns();
    return runLocalAnalysis(content, patterns);
  }

  getRubric() {
    const cfg = loadConfig();
    return {
      version: cfg.rubricVersion,
      scale: "0.0 – 9.0 (bước 0.5, làm tròn chuẩn IELTS .25/.75)",
      disclaimer:
        "Điểm do AI và rubric học thuật ước lượng để luyện tập, không phải điểm thi IELTS chính thức.",
      criteria: [
        {
          code: "TR",
          name: "Task Response / Task Achievement",
          description: "Mức độ trả lời đầy đủ yêu cầu đề bài, phát triển ý và lập luận rõ ràng.",
        },
        {
          code: "CC",
          name: "Coherence & Cohesion",
          description: "Bố cục đoạn văn, tính mạch lạc và cách sử dụng từ nối tự nhiên.",
        },
        {
          code: "LR",
          name: "Lexical Resource",
          description: "Vốn từ học thuật, collocation chính xác và đa dạng diễn đạt.",
        },
        {
          code: "GRA",
          name: "Grammatical Range & Accuracy",
          description: "Độ chính xác ngữ pháp, dấu câu và sự đa dạng cấu trúc câu.",
        },
      ],
    };
  }
}

@Controller("writing")
export class WritingController {
  constructor(private readonly writingService: WritingService) {}

  @Post("analyze-local")
  analyzeLocal(@Body() body: LocalAnalyzeDto) {
    return this.writingService.analyzeLocal(body.content);
  }

  @Get("rubric")
  rubric() {
    return this.writingService.getRubric();
  }
}

@Module({
  controllers: [WritingController],
  providers: [WritingService],
  exports: [WritingService],
})
export class WritingModule {}
