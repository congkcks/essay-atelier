import fs from "node:fs";
import path from "node:path";
import { Injectable, Logger, NotFoundException, type OnModuleInit } from "@nestjs/common";
import { loadConfig } from "../config/env";
import {
  resolveDatasetDir,
  sanitizeDatasetText,
  streamJsonArrayObjects,
} from "./dataset-importer.lib";
import type { ITopicRepository, TopicListPage, TopicRepositoryMeta } from "./topic.repository";

export interface NormalizedWritingPrompt {
  id: string;
  title: string;
  prompt: string;
  level: string | null;
  levelLabel: string;
  category: string;
  writingType: string;
  task: number;
  examModule: string;
  questionType: string;
  minWords: number;
  maxWords: number | null;
  timeLimitMinutes: number;
  source: string;
  sourceId: string;
  license: string;
  figure: Record<string, unknown> | null;
  bulletPoints: string[] | null;
  register: string | null;
  hintVi: string | null;
}

export interface LocalSampleEssayItem {
  id: string;
  promptId: string;
  essay: string;
  wordCount: number;
  scores: {
    tr: number | null;
    cc: number | null;
    lr: number | null;
    gra: number | null;
    mean: number | null;
  };
  referenceCandidate: boolean;
  scoreOrigin: string;
  humanVerified: boolean;
  license: string;
}

export interface LocalTopicListFilter {
  task?: number;
  category?: string;
  level?: string;
  writingType?: string;
  questionType?: string;
  examModule?: string;
  search?: string;
  page?: number;
  limit?: number;
}

interface ManifestFile {
  path: string;
  type: string;
  records?: number;
}

export function normalizeDatasetPromptRecord(
  raw: Record<string, unknown>,
): NormalizedWritingPrompt | null {
  const id = sanitizeDatasetText(raw["id"]);
  const prompt = sanitizeDatasetText(raw["prompt"]);
  if (!id || !prompt) return null;

  const taskNum = Number(raw["task"]);
  const task = taskNum === 1 || taskNum === 2 ? taskNum : 2;
  const examModule = sanitizeDatasetText(raw["exam_module"]) || "chưa xác định";
  const category = sanitizeDatasetText(raw["topic"]) || "Chưa xác định";
  const questionType = sanitizeDatasetText(raw["question_type"]) || "chưa xác định";

  const rawLevel =
    typeof raw["level"] === "string"
      ? sanitizeDatasetText(raw["level"])
      : typeof raw["cefr_level"] === "string"
        ? sanitizeDatasetText(raw["cefr_level"])
        : "";
  const level = rawLevel || null;
  const levelLabel = level ?? "Chưa xác định";

  const rawMinWords = Number(raw["min_words"]);
  const minWords =
    Number.isFinite(rawMinWords) && rawMinWords > 0 ? rawMinWords : task === 1 ? 150 : 250;

  const rawMaxWords = raw["max_words"] != null ? Number(raw["max_words"]) : NaN;
  const maxWords = Number.isFinite(rawMaxWords) && rawMaxWords > 0 ? rawMaxWords : null;

  const rawTime = Number(raw["time_limit_minutes"]);
  const timeLimitMinutes =
    Number.isFinite(rawTime) && rawTime > 0 ? rawTime : task === 1 ? 20 : 40;

  const sourceId = sanitizeDatasetText(raw["source_id"]) || "chưa xác định";
  const license = sanitizeDatasetText(raw["license"]) || "chưa xác định";
  const source = `${sourceId} (${license})`;

  const rawTitle = sanitizeDatasetText(raw["title"]);
  const title = rawTitle || `Task ${task} — ${category}`;
  const writingType = `Task ${task} · ${questionType}`;

  let figure: Record<string, unknown> | null = null;
  if (raw["figure"] && typeof raw["figure"] === "object") {
    figure = { ...(raw["figure"] as Record<string, unknown>) };
    if (typeof figure["image_path"] === "string") {
      const fileName = path.basename(figure["image_path"]);
      figure["image_path"] = `/dataset-assets/task1/${fileName}`;
    }
  }

  const bulletPoints = Array.isArray(raw["bullet_points"])
    ? raw["bullet_points"].map((b) => sanitizeDatasetText(b)).filter(Boolean)
    : null;

  const register =
    typeof raw["register"] === "string" ? sanitizeDatasetText(raw["register"]) || null : null;
  const hintVi =
    typeof raw["hint_vi"] === "string" ? sanitizeDatasetText(raw["hint_vi"]) || null : null;

  return {
    id,
    title,
    prompt,
    level,
    levelLabel,
    category,
    writingType,
    task,
    examModule,
    questionType,
    minWords,
    maxWords,
    timeLimitMinutes,
    source,
    sourceId,
    license,
    figure,
    bulletPoints: bulletPoints && bulletPoints.length > 0 ? bulletPoints : null,
    register,
    hintVi,
  };
}

@Injectable()
export class LocalDatasetService implements OnModuleInit, ITopicRepository {
  private readonly logger = new Logger(LocalDatasetService.name);
  private indexLoaded = false;
  private loadingPromise: Promise<void> | null = null;
  private datasetDir: string | null = null;
  private promptList: NormalizedWritingPrompt[] = [];
  private promptMap = new Map<string, NormalizedWritingPrompt>();
  private byCategory = new Map<string, NormalizedWritingPrompt[]>();
  private byTask = new Map<number, NormalizedWritingPrompt[]>();
  private byLevel = new Map<string, NormalizedWritingPrompt[]>();
  private duplicateSkipped = 0;
  private invalidSkipped = 0;
  private sampleEssaysFilePath: string | null = null;

  async onModuleInit(): Promise<void> {
    await this.ensureIndexLoaded();
  }

  private resolveRootDir(): string | null {
    const cfg = loadConfig();
    return resolveDatasetDir(undefined, cfg.datasetDir);
  }

  async ensureIndexLoaded(): Promise<void> {
    if (this.indexLoaded) return;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = this.loadPromptIndex().finally(() => {
      this.loadingPromise = null;
    });
    return this.loadingPromise;
  }

  private async loadPromptIndex(): Promise<void> {
    const rootDir = this.resolveRootDir();
    this.datasetDir = rootDir;
    this.promptList = [];
    this.promptMap.clear();
    this.byCategory.clear();
    this.byTask.clear();
    this.byLevel.clear();
    this.duplicateSkipped = 0;
    this.invalidSkipped = 0;
    this.sampleEssaysFilePath = null;

    if (!rootDir) {
      this.logger.warn("Dataset directory containing manifest.json was not found.");
      this.indexLoaded = true;
      return;
    }

    const manifestPath = path.join(rootDir, "manifest.json");
    let promptFiles: string[] = [];

    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
        files?: ManifestFile[];
      };
      const files = Array.isArray(manifest.files) ? manifest.files : [];
      promptFiles = files
        .filter((f) => f.type === "writing_prompt")
        .map((f) => path.join(rootDir, f.path));

      const sampleEntry = files.find((f) => f.type === "essay");
      if (sampleEntry) {
        const candidateSamplePath = path.join(rootDir, sampleEntry.path);
        if (fs.existsSync(candidateSamplePath)) {
          this.sampleEssaysFilePath = candidateSamplePath;
        }
      }
    }

    if (promptFiles.length === 0) {
      const ieltsDir = path.join(rootDir, "data", "ielts");
      if (fs.existsSync(ieltsDir)) {
        promptFiles = fs
          .readdirSync(ieltsDir)
          .filter((name) => name.startsWith("writing_task_") && name.endsWith(".json"))
          .map((name) => path.join(ieltsDir, name));
      }
    }

    for (const filePath of promptFiles) {
      if (!fs.existsSync(filePath)) continue;
      for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(filePath)) {
        const normalized = normalizeDatasetPromptRecord(raw);
        if (!normalized) {
          this.invalidSkipped++;
          continue;
        }
        if (this.promptMap.has(normalized.id)) {
          this.duplicateSkipped++;
          continue;
        }
        this.promptMap.set(normalized.id, normalized);
        this.promptList.push(normalized);
      }
    }

    this.promptList.sort(
      (a, b) => a.task - b.task || a.category.localeCompare(b.category) || a.id.localeCompare(b.id),
    );

    for (const item of this.promptList) {
      const catKey = item.category.toLowerCase();
      const catArr = this.byCategory.get(catKey) ?? [];
      catArr.push(item);
      this.byCategory.set(catKey, catArr);

      const taskArr = this.byTask.get(item.task) ?? [];
      taskArr.push(item);
      this.byTask.set(item.task, taskArr);

      const lvlKey = item.levelLabel.toLowerCase();
      const lvlArr = this.byLevel.get(lvlKey) ?? [];
      lvlArr.push(item);
      this.byLevel.set(lvlKey, lvlArr);
    }

    this.indexLoaded = true;
    this.logger.log(
      `Loaded local dataset index: ${this.promptList.length} prompts (duplicates=${this.duplicateSkipped}, invalid=${this.invalidSkipped}) from ${path.basename(rootDir)}`,
    );
  }

  async getMeta(): Promise<TopicRepositoryMeta> {
    await this.ensureIndexLoaded();
    const task1Count = this.byTask.get(1)?.length ?? 0;
    const task2Count = this.byTask.get(2)?.length ?? 0;
    const categories = Array.from(new Set(this.promptList.map((p) => p.category))).sort((a, b) =>
      a.localeCompare(b),
    );
    const writingTypes = Array.from(new Set(this.promptList.map((p) => p.writingType))).sort(
      (a, b) => a.localeCompare(b),
    );
    const questionTypesMap = new Map<string, { questionType: string; task: number }>();
    for (const p of this.promptList) {
      const key = `${p.task}:${p.questionType}`;
      if (!questionTypesMap.has(key)) {
        questionTypesMap.set(key, { questionType: p.questionType, task: p.task });
      }
    }
    const levels = Array.from(new Set(this.promptList.map((p) => p.levelLabel)));

    return {
      datasetAvailable: Boolean(this.datasetDir && this.promptList.length > 0),
      datasetDirName: this.datasetDir ? path.basename(this.datasetDir) : null,
      counts: {
        total: this.promptList.length,
        task1Count,
        task2Count,
        duplicateSkipped: this.duplicateSkipped,
        invalidSkipped: this.invalidSkipped,
      },
      categories,
      topics: categories,
      writingTypes,
      questionTypes: Array.from(questionTypesMap.values()),
      cefrLevels: levels,
    };
  }

  async listTopics(filter: LocalTopicListFilter = {}): Promise<TopicListPage> {
    await this.ensureIndexLoaded();
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(50, Math.max(1, filter.limit ?? 18));

    let filtered = this.promptList;
    if (filter.task === 1 || filter.task === 2) {
      filtered = this.byTask.get(filter.task) ?? [];
    }
    if (filter.category) {
      const cat = filter.category.toLowerCase();
      filtered =
        filter.task === 1 || filter.task === 2
          ? filtered.filter((p) => p.category.toLowerCase() === cat)
          : (this.byCategory.get(cat) ?? []);
    }
    if (filter.level) {
      const lvl = filter.level.toLowerCase();
      filtered = filtered.filter((p) => p.levelLabel.toLowerCase() === lvl);
    }
    if (filter.writingType) {
      const wt = filter.writingType.toLowerCase();
      filtered = filtered.filter((p) => p.writingType.toLowerCase() === wt);
    }
    if (filter.questionType) {
      const qt = filter.questionType.toLowerCase();
      filtered = filtered.filter((p) => p.questionType.toLowerCase() === qt);
    }
    if (filter.examModule) {
      const em = filter.examModule.toLowerCase();
      filtered = filtered.filter((p) => p.examModule.toLowerCase() === em);
    }
    if (filter.search?.trim()) {
      const q = filter.search.trim().toLowerCase();
      filtered = filtered.filter(
        (p) =>
          p.prompt.toLowerCase().includes(q) ||
          p.title.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q),
      );
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const items = filtered.slice(offset, offset + limit);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  async getTopicById(id: string): Promise<NormalizedWritingPrompt> {
    await this.ensureIndexLoaded();
    const item = this.promptMap.get(id);
    if (!item) {
      throw new NotFoundException(`Không tìm thấy đề bài với ID "${id}" trong dataset.`);
    }
    return item;
  }

  async getSampleEssaysByPromptId(promptId: string, limit = 2): Promise<LocalSampleEssayItem[]> {
    await this.ensureIndexLoaded();
    if (!this.sampleEssaysFilePath || !fs.existsSync(this.sampleEssaysFilePath)) {
      return [];
    }

    const matches: LocalSampleEssayItem[] = [];
    for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(
      this.sampleEssaysFilePath,
    )) {
      if (sanitizeDatasetText(raw["prompt_id"]) !== promptId) continue;

      const essay = sanitizeDatasetText(raw["essay"]);
      if (!essay) continue;

      const scoresObj = (raw["criterion_scores"] ?? {}) as Record<string, unknown>;
      matches.push({
        id: sanitizeDatasetText(raw["id"]),
        promptId,
        essay,
        wordCount: Number(raw["word_count"] ?? essay.split(/\s+/).length),
        scores: {
          tr: scoresObj["TR"] != null ? Number(scoresObj["TR"]) : null,
          cc: scoresObj["CC"] != null ? Number(scoresObj["CC"]) : null,
          lr: scoresObj["LR"] != null ? Number(scoresObj["LR"]) : null,
          gra: scoresObj["GRA"] != null ? Number(scoresObj["GRA"]) : null,
          mean: raw["criterion_mean"] != null ? Number(raw["criterion_mean"]) : null,
        },
        referenceCandidate: Boolean(raw["reference_candidate"]),
        scoreOrigin: sanitizeDatasetText(raw["score_origin"]) || "llm_judgment",
        humanVerified: Boolean(raw["human_verified"]),
        license: sanitizeDatasetText(raw["license"]) || "CC-BY-4.0",
      });

      if (matches.length >= limit) break;
    }

    return matches;
  }
}
