import { HttpException, HttpStatus, Global, Injectable, Module } from "@nestjs/common";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { loadConfig } from "../config/env";
import { DatabaseService } from "../db/database.service";
import { aiUsageLogs, gradingJobs, systemSettings, userDailyQuotas, users } from "../db/schema";

export interface RuntimeSettings {
  aiEnabled: boolean;
  fastModeEnabled: boolean;
  deepModeEnabled: boolean;
  defaultDailyQuota: number;
  minWords: number;
  maxWords: number;
  fastMaxTokens: number;
  deepMaxTokens: number;
  aiConcurrency: number;
  dailyGlobalTokenBudget: number;
  monthlyGlobalTokenBudget: number;
}

@Injectable()
export class QuotaService {
  private runtimeSettingsCache: { expiresAt: number; value: RuntimeSettings } | null = null;
  private globalBudgetCache: {
    quotaDate: string;
    expiresAt: number;
    dailyTokens: number;
    monthlyTokens: number;
  } | null = null;

  constructor(private readonly dbService: DatabaseService) {}

  invalidateRuntimeSettingsCache() {
    this.runtimeSettingsCache = null;
  }

  todayDateUtc(): string {
    return new Date().toISOString().slice(0, 10);
  }

  async getRuntimeSettings(): Promise<RuntimeSettings> {
    if (this.runtimeSettingsCache && Date.now() < this.runtimeSettingsCache.expiresAt) {
      return this.runtimeSettingsCache.value;
    }

    const cfg = loadConfig();
    const defaults: RuntimeSettings = {
      aiEnabled: cfg.aiEnabled,
      fastModeEnabled: true,
      deepModeEnabled: true,
      defaultDailyQuota: cfg.defaultDailyAiQuota,
      minWords: cfg.essayMinWords,
      maxWords: cfg.essayMaxWords,
      fastMaxTokens: cfg.aiFastMaxTokens,
      deepMaxTokens: cfg.aiDeepMaxTokens,
      aiConcurrency: cfg.aiMaxConcurrency,
      dailyGlobalTokenBudget: cfg.aiDailyGlobalTokenBudget,
      monthlyGlobalTokenBudget: cfg.aiMonthlyGlobalTokenBudget,
    };

    let resolved = defaults;
    try {
      const [row] = await this.dbService.db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, "runtime"))
        .limit(1);
      if (row?.value && typeof row.value === "object") {
        resolved = { ...defaults, ...(row.value as Partial<RuntimeSettings>) };
      }
    } catch {
      // Fallback to env defaults if settings table not ready
    }
    this.runtimeSettingsCache = {
      expiresAt: Date.now() + 30_000,
      value: resolved,
    };
    return resolved;
  }

  async getUserQuotaSnapshot(userId: string) {
    const today = this.todayDateUtc();
    const [userRow] = await this.dbService.db
      .select({ dailyAiQuota: users.dailyAiQuota })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const [quotaRow] = await this.dbService.db
      .select()
      .from(userDailyQuotas)
      .where(and(eq(userDailyQuotas.userId, userId), eq(userDailyQuotas.quotaDate, today)))
      .limit(1);

    const limit = userRow?.dailyAiQuota ?? loadConfig().defaultDailyAiQuota;
    const used = quotaRow?.usedCount ?? 0;
    const reserved = quotaRow?.reservedCount ?? 0;

    return {
      quotaDate: today,
      limit,
      used,
      reserved,
      remaining: Math.max(0, limit - used - reserved),
      tokensUsedToday: quotaRow?.tokensUsed ?? 0,
    };
  }

  /**
   * Atomically checks global budget, AI kill switch, active job concurrency,
   * and reserves 1 daily AI quota unit inside a PostgreSQL transaction.
   */
  async reserveQuota(userId: string, mode: "fast" | "deep"): Promise<string> {
    const settings = await this.getRuntimeSettings();
    if (!settings.aiEnabled) {
      throw new HttpException(
        {
          code: "AI_DISABLED",
          message:
            "Chức năng chấm AI hiện đang tạm bảo trì. Bạn vẫn có thể viết bài, kiểm tra cục bộ và luyện tập miễn phí.",
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (mode === "fast" && !settings.fastModeEnabled) {
      throw new HttpException(
        { code: "MODE_DISABLED", message: "Chế độ chấm nhanh đang tạm khóa." },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (mode === "deep" && !settings.deepModeEnabled) {
      throw new HttpException(
        { code: "MODE_DISABLED", message: "Chế độ phân tích chuyên sâu đang tạm khóa." },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const today = this.todayDateUtc();
    const startOfDayIso = `${today}T00:00:00.000Z`;
    const startOfMonthIso = `${today.slice(0, 7)}-01T00:00:00.000Z`;
    const startOfMonth = new Date(startOfMonthIso);

    let dailyTokens = 0;
    let monthlyTokens = 0;
    if (
      this.globalBudgetCache &&
      this.globalBudgetCache.quotaDate === today &&
      Date.now() < this.globalBudgetCache.expiresAt
    ) {
      dailyTokens = this.globalBudgetCache.dailyTokens;
      monthlyTokens = this.globalBudgetCache.monthlyTokens;
    } else {
      // Pass ISO strings inside raw SQL filters so postgres-js never rejects raw Date params
      const [budgetRow] = await this.dbService.db
        .select({
          dailyTokens: sql<number>`coalesce(sum(${aiUsageLogs.totalTokens}) filter (where ${aiUsageLogs.createdAt} >= ${startOfDayIso}::timestamptz), 0)::int`,
          monthlyTokens: sql<number>`coalesce(sum(${aiUsageLogs.totalTokens}) filter (where ${aiUsageLogs.createdAt} >= ${startOfMonthIso}::timestamptz), 0)::int`,
        })
        .from(aiUsageLogs)
        .where(gte(aiUsageLogs.createdAt, startOfMonth));
      dailyTokens = budgetRow?.dailyTokens ?? 0;
      monthlyTokens = budgetRow?.monthlyTokens ?? 0;
      this.globalBudgetCache = {
        quotaDate: today,
        expiresAt: Date.now() + 20_000,
        dailyTokens,
        monthlyTokens,
      };
    }

    if (dailyTokens >= settings.dailyGlobalTokenBudget) {
      throw new HttpException(
        {
          code: "GLOBAL_DAILY_BUDGET",
          message:
            "Hệ thống đã đạt giới hạn ngân sách token AI trong ngày. Bạn vẫn có thể dùng kiểm tra cục bộ và luyện tập.",
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (monthlyTokens >= settings.monthlyGlobalTokenBudget) {
      throw new HttpException(
        {
          code: "GLOBAL_MONTHLY_BUDGET",
          message: "Hệ thống đã đạt giới hạn ngân sách token AI trong tháng.",
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return this.dbService.db.transaction(async (tx) => {
      const [userRows, activeRows] = await Promise.all([
        tx
          .select({ dailyAiQuota: users.dailyAiQuota })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1),
        tx
          .select({ cnt: sql<number>`count(*)::int` })
          .from(gradingJobs)
          .where(
            and(
              eq(gradingJobs.userId, userId),
              inArray(gradingJobs.status, ["pending", "processing"]),
            ),
          ),
      ]);
      const userLimit = userRows[0]?.dailyAiQuota ?? settings.defaultDailyQuota;

      if ((activeRows[0]?.cnt ?? 0) >= 2) {
        throw new HttpException(
          {
            code: "TOO_MANY_CONCURRENT_JOBS",
            message:
              "Bạn đang có bài viết đang được chấm. Vui lòng đợi hoàn tất trước khi gửi bài mới.",
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      // Upsert today's quota row and lock it
      await tx
        .insert(userDailyQuotas)
        .values({ userId, quotaDate: today, usedCount: 0, reservedCount: 0, tokensUsed: 0 })
        .onConflictDoNothing();

      const updated = await tx
        .update(userDailyQuotas)
        .set({
          reservedCount: sql`${userDailyQuotas.reservedCount} + 1`,
        })
        .where(
          and(
            eq(userDailyQuotas.userId, userId),
            eq(userDailyQuotas.quotaDate, today),
            sql`(${userDailyQuotas.usedCount} + ${userDailyQuotas.reservedCount}) < ${userLimit}`,
          ),
        )
        .returning({ id: userDailyQuotas.id });

      if (updated.length === 0) {
        throw new HttpException(
          {
            code: "USER_QUOTA_EXCEEDED",
            message: `Bạn đã dùng hết ${userLimit} lượt chấm AI hôm nay. Bạn vẫn có thể viết bài, xem lịch sử và kiểm tra lỗi cục bộ.`,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      return today;
    });
  }

  async commitQuota(userId: string, quotaDate: string, tokensUsed: number) {
    const safeTokens = Math.max(0, tokensUsed);
    if (this.globalBudgetCache && this.globalBudgetCache.quotaDate === quotaDate) {
      this.globalBudgetCache.dailyTokens += safeTokens;
      this.globalBudgetCache.monthlyTokens += safeTokens;
    }
    await this.dbService.db
      .update(userDailyQuotas)
      .set({
        usedCount: sql`${userDailyQuotas.usedCount} + 1`,
        reservedCount: sql`greatest(0, ${userDailyQuotas.reservedCount} - 1)`,
        tokensUsed: sql`${userDailyQuotas.tokensUsed} + ${safeTokens}`,
      })
      .where(and(eq(userDailyQuotas.userId, userId), eq(userDailyQuotas.quotaDate, quotaDate)));
  }

  async releaseQuota(userId: string, quotaDate: string) {
    await this.dbService.db
      .update(userDailyQuotas)
      .set({
        reservedCount: sql`greatest(0, ${userDailyQuotas.reservedCount} - 1)`,
      })
      .where(and(eq(userDailyQuotas.userId, userId), eq(userDailyQuotas.quotaDate, quotaDate)));
  }
}

@Global()
@Module({
  providers: [QuotaService],
  exports: [QuotaService],
})
export class QuotaModule {}
