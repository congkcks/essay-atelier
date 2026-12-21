import { timed } from "../performance";
import fs from "node:fs";
import path from "node:path";
import { Injectable, Logger, NotFoundException, type OnModuleInit } from "@nestjs/common";
import { loadConfig } from "../config/env";
import {
  normalizeLookupText,
  resolveDatasetDir,
  sanitizeDatasetText,
  streamJsonArrayObjects,
} from "./dataset-importer.lib";
import type { ITopicRepository, TopicListPage, TopicRepositoryMeta } from "./topic.repository";

export type PromptSourceType = "verified_exam" | "synthetic_practice" | "original_practice";

export interface NormalizedWritingPrompt {
  id: string;
  title: string;
  prompt: string;
  level: string | null;
  levelLabel: string;
  category: string;
  writingType: string;
  exam: "IELTS" | "GENERAL_ENGLISH";
  task: number; // 1 | 2 | 0 (general writing)
  examModule: string; // academic | general | academic_or_general | general_english
  questionType: string;
  minWords: number;
  maxWords: number | null;
  timeLimitMinutes: number;
  source: string;
  sourceId: string;
  sourceName: string;
  sourceType: PromptSourceType;
  verifiedYear: number | null;
  license: string;
  tags: string[];
  figure: Record<string, unknown> | null;
  bulletPoints: string[] | null;
  register: string | null;
  hintVi: string | null;
  guidance: string | null;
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
  exam?: "IELTS" | "GENERAL_ENGLISH";
  task?: number;
  category?: string;
  level?: string;
  writingType?: string;
  questionType?: string;
  examModule?: string;
  sourceType?: PromptSourceType;
  year?: number;
  search?: string;
  sort?: "default" | "min_words_asc" | "min_words_desc" | "title";
  onlyIds?: Set<string>;
  excludeIds?: Set<string>;
  page?: number;
  limit?: number;
}

interface ManifestFile {
  path: string;
  type: string;
  records?: number;
}

function normalizeQuestionTypeSlug(raw: string): string {
  const s = raw.trim().toLowerCase().replace(/_/g, "-");
  if (!s) return "general";
  if (s === "line" || s === "line-graph") return "line";
  if (s === "bar" || s === "bar-chart") return "bar";
  if (s === "pie" || s === "pie-chart") return "pie";
  if (s === "agree-disagree" || s === "opinion") return "opinion";
  if (s === "problem-solution" || s === "causes-solutions") return s;
  return s;
}

function normalizeCategorySlug(raw: string): string {
  const s = raw.trim();
  if (!s) return "general";
  return s.toLowerCase().replace(/\s+/g, "-");
}

function inferSourceType(
  sourceId: string,
  rawSourceObj?: Record<string, unknown>,
): PromptSourceType {
  const rawType = typeof rawSourceObj?.["type"] === "string" ? rawSourceObj["type"] : "";
  if (rawType === "verified-exam" || rawType === "verified_exam") return "verified_exam";
  if (sourceId === "original") return "original_practice";
  return "synthetic_practice";
}

export function normalizeDatasetPromptRecord(
  raw: Record<string, unknown>,
): NormalizedWritingPrompt | null {
  const id = sanitizeDatasetText(raw["id"]);
  const prompt = sanitizeDatasetText(raw["prompt"]);
  if (!id || !prompt) return null;

  const isDatasetWrting =
    typeof raw["writingType"] === "string" ||
    typeof raw["recommendedMinutes"] === "number" ||
    (raw["source"] !== null && typeof raw["source"] === "object");

  const rawExam = sanitizeDatasetText(raw["exam"]).toUpperCase();
  const writingTypeRaw = sanitizeDatasetText(raw["writingType"]).toLowerCase();

  let exam: "IELTS" | "GENERAL_ENGLISH" = "IELTS";
  let task = 2;
  let examModule = sanitizeDatasetText(raw["exam_module"]) || "academic_or_general";

  if (
    rawExam === "GENERAL_ENGLISH" ||
    writingTypeRaw === "general-writing" ||
    raw["task"] === null
  ) {
    exam = "GENERAL_ENGLISH";
    task = 0;
    examModule = "general_english";
  } else {
    const taskNum = Number(raw["task"]);
    task = taskNum === 1 || taskNum === 2 ? taskNum : 2;
    if (writingTypeRaw === "task1-academic") {
      task = 1;
      examModule = "academic";
    } else if (writingTypeRaw === "task1-general") {
      task = 1;
      examModule = "general";
    } else if (writingTypeRaw === "task2") {
      task = 2;
      examModule = "academic_or_general";
    }
  }

  const category = normalizeCategorySlug(
    sanitizeDatasetText(raw["category"]) || sanitizeDatasetText(raw["topic"]) || "general",
  );
  const questionType = normalizeQuestionTypeSlug(
    sanitizeDatasetText(raw["question_type"]) || sanitizeDatasetText(raw["type"]) || "general",
  );

  const rawLevel =
    typeof raw["level"] === "string"
      ? sanitizeDatasetText(raw["level"])
      : typeof raw["cefr_level"] === "string"
        ? sanitizeDatasetText(raw["cefr_level"])
        : "";
  const level = rawLevel || null;
  const levelLabel = level ?? "Chưa xác định";

  const rawMinWords = Number(raw["minWords"] ?? raw["min_words"]);
  const minWords =
    Number.isFinite(rawMinWords) && rawMinWords > 0
      ? rawMinWords
      : task === 1
        ? 150
        : task === 2
          ? 250
          : 80;

  const rawMaxWords = raw["max_words"] != null ? Number(raw["max_words"]) : NaN;
  const maxWords = Number.isFinite(rawMaxWords) && rawMaxWords > 0 ? rawMaxWords : null;

  const rawTime = Number(raw["recommendedMinutes"] ?? raw["time_limit_minutes"]);
  const timeLimitMinutes =
    Number.isFinite(rawTime) && rawTime > 0 ? rawTime : task === 1 ? 20 : task === 2 ? 40 : 15;

  const rawSourceObj =
    raw["source"] && typeof raw["source"] === "object"
      ? (raw["source"] as Record<string, unknown>)
      : undefined;

  const sourceId =
    sanitizeDatasetText(rawSourceObj?.["id"]) ||
    sanitizeDatasetText(raw["source_id"]) ||
    "original";
  const sourceName = sanitizeDatasetText(rawSourceObj?.["name"]) || sourceId;
  const license =
    sanitizeDatasetText(rawSourceObj?.["license"]) ||
    sanitizeDatasetText(raw["license"]) ||
    "CC-BY-4.0";
  const sourceType = inferSourceType(sourceId, rawSourceObj);
  const source = `${sourceId} (${license})`;

  const rawYear = Number(raw["verifiedYear"] ?? raw["year"]);
  const verifiedYear =
    sourceType === "verified_exam" &&
    Number.isInteger(rawYear) &&
    rawYear >= 2000 &&
    rawYear <= 2030
      ? rawYear
      : null;

  const rawTitle = sanitizeDatasetText(raw["title"]);
  const title =
    rawTitle ||
    (exam === "GENERAL_ENGLISH" ? `General Writing — ${category}` : `Task ${task} — ${category}`);
  const writingType =
    exam === "GENERAL_ENGLISH"
      ? `General · ${questionType}`
      : isDatasetWrting && writingTypeRaw
        ? `${writingTypeRaw} · ${questionType}`
        : `Task ${task} · ${questionType}`;

  let figure: Record<string, unknown> | null = null;
  if (raw["figure"] && typeof raw["figure"] === "object") {
    figure = { ...(raw["figure"] as Record<string, unknown>) };
    if (typeof figure["image_path"] === "string") {
      const fileName = path.basename(figure["image_path"]);
      figure["image_path"] = `/dataset-assets/task1/${fileName}`;
    }
  } else if (raw["chartData"] && typeof raw["chartData"] === "object") {
    const cd = raw["chartData"] as Record<string, unknown>;
    figure = {
      kind: sanitizeDatasetText(cd["type"]) || questionType,
      title: sanitizeDatasetText(cd["title"]) || title,
      unit: sanitizeDatasetText(cd["unit"]) || undefined,
      labels: Array.isArray(cd["labels"]) ? cd["labels"] : undefined,
      series: Array.isArray(cd["series"]) ? cd["series"] : undefined,
      steps: Array.isArray(cd["steps"]) ? cd["steps"] : undefined,
      description: sanitizeDatasetText(raw["figureDescription"]) || undefined,
      image_path:
        typeof raw["imagePath"] === "string"
          ? `/dataset-assets/charts/${path.basename(raw["imagePath"])}`
          : undefined,
    };
  }

  const bulletPoints = Array.isArray(raw["bulletPoints"] ?? raw["bullet_points"])
    ? ((raw["bulletPoints"] ?? raw["bullet_points"]) as unknown[])
        .map((b) => sanitizeDatasetText(b))
        .filter(Boolean)
    : null;

  const register =
    typeof (raw["letterTone"] ?? raw["register"]) === "string"
      ? sanitizeDatasetText(raw["letterTone"] ?? raw["register"]) || null
      : null;
  const hintVi =
    typeof raw["hint_vi"] === "string" ? sanitizeDatasetText(raw["hint_vi"]) || null : null;
  const guidance =
    typeof raw["guidance"] === "string" ? sanitizeDatasetText(raw["guidance"]) || null : null;

  const tags = Array.isArray(raw["tags"])
    ? (raw["tags"] as unknown[]).map((t) => sanitizeDatasetText(t)).filter(Boolean)
    : [category, questionType];

  return {
    id,
    title,
    prompt,
    level,
    levelLabel,
    category,
    writingType,
    exam,
    task,
    examModule,
    questionType,
    minWords,
    maxWords,
    timeLimitMinutes,
    source,
    sourceId,
    sourceName,
    sourceType,
    verifiedYear,
    license,
    tags,
    figure,
    bulletPoints: bulletPoints && bulletPoints.length > 0 ? bulletPoints : null,
    register,
    hintVi,
    guidance,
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
  private seenPrompts = new Set<string>();
  private byCategory = new Map<string, NormalizedWritingPrompt[]>();
  private byTask = new Map<number, NormalizedWritingPrompt[]>();
  private duplicateSkipped = 0;
  private invalidSkipped = 0;
  private sampleEssaysFiles: string[] = [];

  async onModuleInit(): Promise<void> {
    const start = performance.now(),
      heap = process.memoryUsage().heapUsed;
    await timed("dataset_init", () => this.ensureIndexLoaded());
    this.logger.log(
      JSON.stringify({
        event: "dataset_perf",
        count: this.promptList.length,
        ms: performance.now() - start,
        heapDelta: process.memoryUsage().heapUsed - heap,
      }),
    );
  }

  private resolveRootDir(): string | null {
    const cfg = loadConfig();
    if (cfg.datasetDir && cfg.datasetDir !== "all" && cfg.datasetDir !== "auto") {
      return resolveDatasetDir(undefined, cfg.datasetDir);
    }
    return resolveDatasetDir(undefined, undefined);
  }

  async ensureIndexLoaded(): Promise<void> {
    if (this.indexLoaded) return;
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = this.loadPromptIndex().finally(() => {
      this.loadingPromise = null;
    });
    return this.loadingPromise;
  }

  private addPromptRecord(raw: Record<string, unknown>) {
    const normalized = normalizeDatasetPromptRecord(raw);
    if (!normalized) {
      this.invalidSkipped++;
      return;
    }
    const promptFingerprint = `${normalized.exam}:${normalized.task}:${normalizeLookupText(normalized.prompt)}`;
    if (this.promptMap.has(normalized.id) || this.seenPrompts.has(promptFingerprint)) {
      this.duplicateSkipped++;
      return;
    }
    this.seenPrompts.add(promptFingerprint);
    this.promptMap.set(normalized.id, normalized);
    this.promptList.push(normalized);
  }

  private async loadPromptIndex(): Promise<void> {
    const cfg = loadConfig();
    const explicitSingleDir = Boolean(
      cfg.datasetDir &&
      cfg.datasetDir !== "all" &&
      cfg.datasetDir !== "auto" &&
      cfg.datasetDir.trim() !== "",
    );

    const rootDir = this.resolveRootDir();
    this.datasetDir = rootDir;
    this.promptList = [];
    this.promptMap.clear();
    this.seenPrompts.clear();
    this.byCategory.clear();
    this.byTask.clear();
    this.duplicateSkipped = 0;
    this.invalidSkipped = 0;
    this.sampleEssaysFiles = [];

    const promptFiles: string[] = [];

    // 1. Load primary ielts-writing-dataset (or explicit DATASET_DIR)
    if (rootDir) {
      const manifestPath = path.join(rootDir, "manifest.json");
      if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
          files?: ManifestFile[];
        };
        const files = Array.isArray(manifest.files) ? manifest.files : [];
        for (const f of files) {
          const full = path.join(rootDir, f.path);
          if (f.type === "writing_prompt" && fs.existsSync(full)) {
            promptFiles.push(full);
          } else if (f.type === "essay" && fs.existsSync(full)) {
            this.sampleEssaysFiles.push(full);
          }
        }
      }

      if (promptFiles.length === 0) {
        const ieltsDir = path.join(rootDir, "data", "ielts");
        if (fs.existsSync(ieltsDir)) {
          for (const name of fs.readdirSync(ieltsDir)) {
            if (name.startsWith("writing_task_") && name.endsWith(".json")) {
              promptFiles.push(path.join(ieltsDir, name));
            }
          }
        }
      }
    }

    // 2. Also load extended datasetwrting package unless pinned to single dir (e.g. unit test)
    const datasetWrtingDir = path.resolve(process.cwd(), "datasetwrting", "resources");
    if (!explicitSingleDir && fs.existsSync(datasetWrtingDir)) {
      const datasetsSubdir = path.join(datasetWrtingDir, "datasets");
      if (fs.existsSync(datasetsSubdir)) {
        const walkJsonFiles = (dir: string) => {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walkJsonFiles(full);
            else if (entry.isFile() && entry.name.endsWith(".json")) {
              promptFiles.push(full);
            }
          }
        };
        walkJsonFiles(datasetsSubdir);
      }
      const task2Samples = path.join(datasetWrtingDir, "sample-essays", "task2-samples.json");
      if (fs.existsSync(task2Samples)) {
        this.sampleEssaysFiles.push(task2Samples);
      }
      if (!this.datasetDir) {
        this.datasetDir = datasetWrtingDir;
      }
    }

    if (promptFiles.length === 0) {
      this.logger.warn("No local writing prompt dataset directories found.");
      this.indexLoaded = true;
      return;
    }

    for (const filePath of promptFiles) {
      if (!fs.existsSync(filePath)) continue;
      for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(filePath)) {
        this.addPromptRecord(raw);
      }
    }

    this.promptList.sort(
      (a, b) =>
        (a.exam === b.exam ? 0 : a.exam === "IELTS" ? -1 : 1) ||
        a.task - b.task ||
        a.category.localeCompare(b.category) ||
        a.id.localeCompare(b.id),
    );

    for (const item of this.promptList) {
      const catKey = item.category.toLowerCase();
      const catArr = this.byCategory.get(catKey) ?? [];
      catArr.push(item);
      this.byCategory.set(catKey, catArr);

      const taskArr = this.byTask.get(item.task) ?? [];
      taskArr.push(item);
      this.byTask.set(item.task, taskArr);
    }

    this.indexLoaded = true;
    this.logger.log(
      `Loaded local dataset index: ${this.promptList.length} prompts (duplicates=${this.duplicateSkipped}, invalid=${this.invalidSkipped})`,
    );
  }

  private metadata?: TopicRepositoryMeta;

  async getMeta(): Promise<TopicRepositoryMeta> {
    await this.ensureIndexLoaded();
    if (this.metadata) return this.metadata;
    const task1Count = this.byTask.get(1)?.length ?? 0;
    const task2Count = this.byTask.get(2)?.length ?? 0;
    const generalCount = this.byTask.get(0)?.length ?? 0;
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
    const sourceIds = Array.from(new Set(this.promptList.map((p) => p.sourceId))).sort();

    return (this.metadata = {
      datasetAvailable: this.promptList.length > 0,
      datasetDirName: this.datasetDir ? path.basename(this.datasetDir) : null,
      counts: {
        total: this.promptList.length,
        task1Count,
        task2Count,
        generalCount,
        duplicateSkipped: this.duplicateSkipped,
        invalidSkipped: this.invalidSkipped,
      },
      categories,
      topics: categories,
      writingTypes,
      questionTypes: Array.from(questionTypesMap.values()).sort(
        (a, b) => a.task - b.task || a.questionType.localeCompare(b.questionType),
      ),
      cefrLevels: levels,
      sourceIds,
    });
  }

  private applyFilters(filter: LocalTopicListFilter): NormalizedWritingPrompt[] {
    let filtered = this.promptList;
    if (filter.task === 0 || filter.task === 1 || filter.task === 2) {
      filtered = this.byTask.get(filter.task) ?? [];
    }
    if (filter.exam) {
      filtered = filtered.filter((p) => p.exam === filter.exam);
    }
    if (filter.category) {
      const cat = filter.category.toLowerCase();
      filtered = filtered.filter((p) => p.category.toLowerCase() === cat);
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
    if (filter.sourceType) {
      filtered = filtered.filter((p) => p.sourceType === filter.sourceType);
    }
    if (filter.year) {
      filtered = filtered.filter((p) => p.verifiedYear === filter.year);
    }
    if (filter.onlyIds) {
      filtered = filtered.filter((p) => filter.onlyIds!.has(p.id));
    }
    if (filter.excludeIds && filter.excludeIds.size > 0) {
      filtered = filtered.filter((p) => !filter.excludeIds!.has(p.id));
    }
    if (filter.search?.trim()) {
      const q = filter.search.trim().toLowerCase();
      filtered = filtered.filter(
        (p) =>
          p.prompt.toLowerCase().includes(q) ||
          p.title.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.questionType.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q),
      );
    }

    if (filter.sort === "min_words_asc") {
      filtered = [...filtered].sort((a, b) => a.minWords - b.minWords);
    } else if (filter.sort === "min_words_desc") {
      filtered = [...filtered].sort((a, b) => b.minWords - a.minWords);
    } else if (filter.sort === "title") {
      filtered = [...filtered].sort((a, b) => a.title.localeCompare(b.title));
    }

    return filtered;
  }

  async listTopics(filter: LocalTopicListFilter = {}): Promise<TopicListPage> {
    await this.ensureIndexLoaded();
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(50, Math.max(1, filter.limit ?? 18));

    const filtered = this.applyFilters(filter);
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

  async getRandomTopic(filter: LocalTopicListFilter = {}): Promise<NormalizedWritingPrompt> {
    await this.ensureIndexLoaded();
    const filtered = this.applyFilters(filter);
    if (filtered.length === 0) {
      throw new NotFoundException("Không tìm thấy đề bài phù hợp với bộ lọc hiện tại.");
    }
    const idx = Math.floor(Math.random() * filtered.length);
    return filtered[idx]!;
  }

  async getDailyChallenge(): Promise<{
    date: string;
    ieltsPrompt: NormalizedWritingPrompt | null;
    generalPrompt: NormalizedWritingPrompt | null;
  }> {
    await this.ensureIndexLoaded();
    const today = new Date().toISOString().slice(0, 10);
    let seed = 0;
    for (let i = 0; i < today.length; i++) {
      seed = (seed * 31 + today.charCodeAt(i)) >>> 0;
    }
    const ieltsPool = this.promptList.filter((p) => p.exam === "IELTS");
    const generalPool = this.promptList.filter((p) => p.exam === "GENERAL_ENGLISH");
    return {
      date: today,
      ieltsPrompt: ieltsPool.length > 0 ? ieltsPool[seed % ieltsPool.length]! : null,
      generalPrompt: generalPool.length > 0 ? generalPool[seed % generalPool.length]! : null,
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

  private normalizeSampleEssayRecord(
    raw: Record<string, unknown>,
    forcedPromptId?: string,
  ): LocalSampleEssayItem | null {
    const promptId = sanitizeDatasetText(raw["prompt_id"] ?? raw["topicId"]);
    if (!promptId || (forcedPromptId && promptId !== forcedPromptId)) return null;

    const essay = sanitizeDatasetText(raw["essay"]);
    if (!essay) return null;

    const scoresObj = (raw["criterion_scores"] ?? raw["scores"] ?? {}) as Record<string, unknown>;
    const rawMean = raw["criterion_mean"] ?? raw["meanScore"];
    const rawSource =
      raw["source"] && typeof raw["source"] === "object"
        ? (raw["source"] as Record<string, unknown>)
        : undefined;

    return {
      id: sanitizeDatasetText(raw["id"]),
      promptId,
      essay,
      wordCount: Number(raw["word_count"] ?? raw["wordCount"] ?? essay.split(/\s+/).length),
      scores: {
        tr: scoresObj["TR"] != null ? Number(scoresObj["TR"]) : null,
        cc: scoresObj["CC"] != null ? Number(scoresObj["CC"]) : null,
        lr: scoresObj["LR"] != null ? Number(scoresObj["LR"]) : null,
        gra: scoresObj["GRA"] != null ? Number(scoresObj["GRA"]) : null,
        mean: rawMean != null ? Number(rawMean) : null,
      },
      referenceCandidate: Boolean(raw["reference_candidate"] ?? true),
      scoreOrigin: sanitizeDatasetText(raw["score_origin"] ?? raw["labelOrigin"]) || "llm_judgment",
      humanVerified: Boolean(raw["human_verified"] ?? raw["humanVerified"]),
      license: sanitizeDatasetText(rawSource?.["license"] ?? raw["license"]) || "CC-BY-4.0",
    };
  }

  async getSampleEssaysByPromptId(promptId: string, limit = 2): Promise<LocalSampleEssayItem[]> {
    await this.ensureIndexLoaded();
    const matches: LocalSampleEssayItem[] = [];

    for (const filePath of this.sampleEssaysFiles) {
      if (!fs.existsSync(filePath)) continue;
      for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(filePath)) {
        const item = this.normalizeSampleEssayRecord(raw, promptId);
        if (!item) continue;
        matches.push(item);
        if (matches.length >= limit) return matches;
      }
    }

    return matches;
  }

  async listSampleEssays(params: { page?: number; limit?: number; minBand?: number }) {
    await this.ensureIndexLoaded();
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(20, Math.max(1, params.limit ?? 8));
    const skip = (page - 1) * limit;
    const collected: Array<LocalSampleEssayItem & { promptTitle?: string; task?: number }> = [];
    let matched = 0;

    for (const filePath of this.sampleEssaysFiles) {
      if (!fs.existsSync(filePath)) continue;
      for await (const raw of streamJsonArrayObjects<Record<string, unknown>>(filePath)) {
        const item = this.normalizeSampleEssayRecord(raw);
        if (!item) continue;
        if (params.minBand && (item.scores.mean ?? 0) < params.minBand) continue;

        if (matched >= skip && collected.length < limit) {
          const topic = this.promptMap.get(item.promptId);
          collected.push({
            ...item,
            promptTitle: topic?.title,
            task: topic?.task,
          });
        }
        matched++;
        if (collected.length >= limit && matched > skip + limit + 40) break;
      }
      if (collected.length >= limit) break;
    }

    return {
      items: collected,
      pagination: {
        page,
        limit,
        hasMore: matched > skip + collected.length,
      },
    };
  }
}
