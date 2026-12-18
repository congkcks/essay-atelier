import fs from "node:fs";
import path from "node:path";
import { Body, Controller, Get, Injectable, Module, Post } from "@nestjs/common";
import { IsString, MaxLength } from "class-validator";
import { sql } from "drizzle-orm";
import { DatabaseService } from "../db/database.service";
import {
  mapErrorCategoryToGroup,
  resolveDatasetDir,
  streamJsonArrayObjects,
} from "../dataset/dataset-importer.lib";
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

    // Prefer local dataset file first (fast <10ms, zero DB roundtrip to Supabase)
    const root = resolveDatasetDir(undefined, "ielts-writing-dataset");
    const filePath = root ? path.join(root, "data/grammar/error_correction.json") : "";
    if (filePath && fs.existsSync(filePath)) {
      const localItems: DatasetErrorPatternRef[] = [];
      for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(filePath)) {
        const incorrect = String(raw["incorrect"] ?? "").trim();
        if (incorrect.length < 6 || incorrect.length > 70) continue;
        const category = String(raw["category"] ?? "grammar");
        localItems.push({
          id: String(raw["id"] ?? `err_${localItems.length}`),
          incorrect,
          correct: String(raw["correct"] ?? "").trim(),
          normalizedIncorrect: incorrect.toLowerCase(),
          category,
          errorGroup: mapErrorCategoryToGroup(category),
          explanationVi: typeof raw["explanation_vi"] === "string" ? raw["explanation_vi"] : null,
          explanationEn: typeof raw["explanation_en"] === "string" ? raw["explanation_en"] : null,
        });
        if (localItems.length >= 400) break;
      }
      this.patternCache = { expiresAt: Date.now() + 30 * 60 * 1000, items: localItems };
      return localItems;
    }

    if (!this.dbService.isConfigured) return [];

    // Fallback to DB only if local dataset file is absent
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

    this.patternCache = { expiresAt: Date.now() + 30 * 60 * 1000, items: rows };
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
