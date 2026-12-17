import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, Min } from "class-validator";
import { desc, eq, gte, sql } from "drizzle-orm";
import { AdminGuard, JwtAuthGuard } from "../auth/auth.guard";
import { AiProviderService } from "../ai-provider/ai-provider.service";
import { maskApiKey } from "../ai-provider/model-selector";
import { loadConfig } from "../config/env";
import { DatabaseService } from "../db/database.service";
import {
  aiUsageLogs,
  datasetImportLogs,
  gradingCache,
  gradingJobs,
  submissions,
  systemSettings,
  users,
  writingPrompts,
} from "../db/schema";
import { QuotaService, type RuntimeSettings } from "../quota/quota.module";
import { TopicsModule } from "../topics/topics.module";
import { TopicsService } from "../topics/topics.service";

class UpdateSettingsDto {
  @IsOptional()
  @IsBoolean()
  aiEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  fastModeEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  deepModeEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  defaultDailyQuota?: number;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(300)
  minWords?: number;

  @IsOptional()
  @IsInt()
  @Min(200)
  @Max(3000)
  maxWords?: number;

  @IsOptional()
  @IsInt()
  @Min(150)
  @Max(1200)
  fastMaxTokens?: number;

  @IsOptional()
  @IsInt()
  @Min(300)
  @Max(2000)
  deepMaxTokens?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  aiConcurrency?: number;

  @IsOptional()
  @IsInt()
  @Min(1000)
  dailyGlobalTokenBudget?: number;

  @IsOptional()
  @IsInt()
  @Min(10000)
  monthlyGlobalTokenBudget?: number;
}

class UpdateUserAdminDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  dailyAiQuota?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsIn(["user", "admin"])
  role?: "user" | "admin";
}

class CreateTopicDto {
  @IsInt()
  @Min(1)
  @Max(2)
  task!: number;

  @IsString()
  examModule!: string;

  @IsString()
  topic!: string;

  @IsString()
  questionType!: string;

  @IsString()
  cefrLevel!: string;

  @IsString()
  prompt!: string;

  @IsInt()
  @Min(50)
  @Max(600)
  minWords!: number;

  @IsInt()
  @Min(10)
  @Max(90)
  timeLimitMinutes!: number;

  @IsOptional()
  @IsString()
  hintVi?: string;
}

class UpdateTopicDto {
  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;

  @IsOptional()
  @IsString()
  prompt?: string;

  @IsOptional()
  @IsString()
  hintVi?: string;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly quotaService: QuotaService,
    private readonly aiProvider: AiProviderService,
    private readonly topicsService: TopicsService,
  ) {}

  async getOverview() {
    const db = this.dbService.db;
    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [counts, aiStats, cacheSavings, recentErrors] = await Promise.all([
      db
        .select({
          usersCount: sql<number>`(select count(*)::int from public.users)`,
          promptsCount: sql<number>`(select count(*)::int from public.writing_prompts)`,
          submissionsCount: sql<number>`(select count(*)::int from public.submissions)`,
          activeJobsCount: sql<number>`(select count(*)::int from public.grading_jobs where status in ('pending','processing'))`,
        })
        .from(sql`(select 1) as _one`),

      db
        .select({
          totalEvents: sql<number>`count(*)::int`,
          aiCalls: sql<number>`count(*) filter (where ${aiUsageLogs.cacheHit} = false and ${aiUsageLogs.status} != 'cache_hit')::int`,
          cacheHits: sql<number>`count(*) filter (where ${aiUsageLogs.cacheHit} = true or ${aiUsageLogs.status} = 'cache_hit')::int`,
          errorCount: sql<number>`count(*) filter (where ${aiUsageLogs.status} in ('error','timeout','circuit_open'))::int`,
          totalInputTokens: sql<number>`coalesce(sum(${aiUsageLogs.inputTokens}), 0)::int`,
          totalOutputTokens: sql<number>`coalesce(sum(${aiUsageLogs.outputTokens}), 0)::int`,
          totalTokens: sql<number>`coalesce(sum(${aiUsageLogs.totalTokens}), 0)::int`,
          totalCostUsd: sql<string>`coalesce(sum(${aiUsageLogs.estimatedCostUsd}), 0)::text`,
          avgLatencyMs: sql<number>`coalesce(round(avg(${aiUsageLogs.latencyMs}) filter (where ${aiUsageLogs.status} = 'success')), 0)::int`,
          tokens24h: sql<number>`coalesce(sum(${aiUsageLogs.totalTokens}) filter (where ${aiUsageLogs.createdAt} >= ${last24h}), 0)::int`,
        })
        .from(aiUsageLogs),

      db
        .select({
          totalCacheHits: sql<number>`coalesce(sum(${gradingCache.hitCount}), 0)::int`,
          localOnlySubmissions: sql<number>`(select count(*)::int from public.submissions where grading_mode = 'local')`,
        })
        .from(gradingCache),

      db
        .select({
          id: aiUsageLogs.id,
          operation: aiUsageLogs.operation,
          model: aiUsageLogs.model,
          status: aiUsageLogs.status,
          errorCode: aiUsageLogs.errorCode,
          latencyMs: aiUsageLogs.latencyMs,
          createdAt: aiUsageLogs.createdAt,
        })
        .from(aiUsageLogs)
        .where(sql`${aiUsageLogs.status} in ('error','timeout','circuit_open')`)
        .orderBy(desc(aiUsageLogs.createdAt))
        .limit(10),
    ]);

    const ai = aiStats[0];
    const totalRequests = (ai?.aiCalls ?? 0) + (ai?.cacheHits ?? 0);
    const cacheHitRate =
      totalRequests > 0 ? Number((((ai?.cacheHits ?? 0) / totalRequests) * 100).toFixed(1)) : 0;

    return {
      counts: counts[0] ?? {
        usersCount: 0,
        promptsCount: 0,
        submissionsCount: 0,
        activeJobsCount: 0,
      },
      aiUsage: {
        aiCalls: ai?.aiCalls ?? 0,
        cacheHits: ai?.cacheHits ?? 0,
        cacheHitRate,
        errorCount: ai?.errorCount ?? 0,
        totalInputTokens: ai?.totalInputTokens ?? 0,
        totalOutputTokens: ai?.totalOutputTokens ?? 0,
        totalTokens: ai?.totalTokens ?? 0,
        tokens24h: ai?.tokens24h ?? 0,
        estimatedCostUsd: Number(ai?.totalCostUsd ?? 0),
        avgLatencyMs: ai?.avgLatencyMs ?? 0,
        requestsSaved:
          (cacheSavings[0]?.totalCacheHits ?? 0) + (cacheSavings[0]?.localOnlySubmissions ?? 0),
      },
      providerStatus: this.getMaskedAiStatus(),
      recentErrors,
    };
  }

  getMaskedAiStatus() {
    const cfg = loadConfig();
    return {
      ...this.aiProvider.getStatus(),
      maskedApiKey: maskApiKey(cfg.shopAiKeyApiKey),
      baseUrl: cfg.shopAiKeyBaseUrl || "Chưa cấu hình",
    };
  }

  async testAiConnection() {
    const res = await this.aiProvider.testConnection();
    return {
      ok: res.data.ok,
      model: res.model,
      latencyMs: res.latencyMs,
      tokens: res.inputTokens + res.outputTokens,
    };
  }

  async listUsers() {
    const rows = await this.dbService.db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        cefrLevel: users.cefrLevel,
        targetBand: users.targetBand,
        dailyAiQuota: users.dailyAiQuota,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(100);
    return { items: rows };
  }

  async updateUser(id: string, dto: UpdateUserAdminDto) {
    const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (dto.dailyAiQuota !== undefined) patch.dailyAiQuota = dto.dailyAiQuota;
    if (dto.isActive !== undefined) patch.isActive = dto.isActive;
    if (dto.role !== undefined) patch.role = dto.role;

    const [updated] = await this.dbService.db
      .update(users)
      .set(patch)
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        dailyAiQuota: users.dailyAiQuota,
        isActive: users.isActive,
      });

    return { user: updated };
  }

  async listJobs() {
    const rows = await this.dbService.db
      .select()
      .from(gradingJobs)
      .orderBy(desc(gradingJobs.createdAt))
      .limit(40);
    return { items: rows };
  }

  async getSettings() {
    const runtime = await this.quotaService.getRuntimeSettings();
    return { runtime };
  }

  async updateSettings(dto: UpdateSettingsDto) {
    const current = await this.quotaService.getRuntimeSettings();
    const next: RuntimeSettings = { ...current, ...dto };
    await this.dbService.db
      .insert(systemSettings)
      .values({ key: "runtime", value: next, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: { value: next, updatedAt: new Date() },
      });
    return { runtime: next };
  }

  async createTopic(dto: CreateTopicDto) {
    const id = `writing_prompt_admin_${Date.now().toString(36)}`;
    const [created] = await this.dbService.db
      .insert(writingPrompts)
      .values({
        id,
        task: dto.task,
        examModule: dto.examModule,
        topic: dto.topic,
        questionType: dto.questionType,
        cefrLevel: dto.cefrLevel,
        difficulty: "standard",
        prompt: dto.prompt,
        minWords: dto.minWords,
        timeLimitMinutes: dto.timeLimitMinutes,
        hintVi: dto.hintVi ?? null,
        sourceId: "admin",
        license: "original-project-content",
        synthetic: true,
        isPublished: true,
      })
      .returning();
    this.topicsService.invalidateMetaCache();
    return { prompt: created };
  }

  async updateTopic(id: string, dto: UpdateTopicDto) {
    const patch: Partial<typeof writingPrompts.$inferInsert> = {};
    if (dto.isPublished !== undefined) patch.isPublished = dto.isPublished;
    if (dto.prompt !== undefined) patch.prompt = dto.prompt;
    if (dto.hintVi !== undefined) patch.hintVi = dto.hintVi;

    const [updated] = await this.dbService.db
      .update(writingPrompts)
      .set(patch)
      .where(eq(writingPrompts.id, id))
      .returning();
    this.topicsService.invalidateMetaCache();
    return { prompt: updated };
  }

  async getDatasetLogs() {
    const logs = await this.dbService.db
      .select()
      .from(datasetImportLogs)
      .orderBy(desc(datasetImportLogs.createdAt))
      .limit(30);
    return { items: logs };
  }
}

@Controller("admin")
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get("overview")
  overview() {
    return this.adminService.getOverview();
  }

  @Get("users")
  users() {
    return this.adminService.listUsers();
  }

  @Patch("users/:id")
  updateUser(@Param("id") id: string, @Body() body: UpdateUserAdminDto) {
    return this.adminService.updateUser(id, body);
  }

  @Get("jobs")
  jobs() {
    return this.adminService.listJobs();
  }

  @Get("settings")
  settings() {
    return this.adminService.getSettings();
  }

  @Patch("settings")
  updateSettings(@Body() body: UpdateSettingsDto) {
    return this.adminService.updateSettings(body);
  }

  @Get("ai/status")
  aiStatus() {
    return this.adminService.getMaskedAiStatus();
  }

  @Post("ai/test")
  testAi() {
    return this.adminService.testAiConnection();
  }

  @Post("topics")
  createTopic(@Body() body: CreateTopicDto) {
    return this.adminService.createTopic(body);
  }

  @Patch("topics/:id")
  updateTopic(@Param("id") id: string, @Body() body: UpdateTopicDto) {
    return this.adminService.updateTopic(id, body);
  }

  @Get("dataset-logs")
  datasetLogs() {
    return this.adminService.getDatasetLogs();
  }
}

@Module({
  imports: [TopicsModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
