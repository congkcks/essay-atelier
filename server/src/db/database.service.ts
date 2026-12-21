import { step } from "../performance";
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { sql } from "drizzle-orm";
import * as schema from "./schema";
import { loadConfig } from "../config/env";

export type DbInstance = PostgresJsDatabase<typeof schema>;

// One outstanding query per socket for transaction poolers. Keep the pool
// parallel across sockets and let the driver cancel work, not just the caller.
export const runtimeQueryLimits = {
  max_pipeline: 1,
  queue_timeout: 5,
  query_timeout: 10,
  cancel_timeout: 2,
} as const;

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private client: Sql | null = null;
  private _db: DbInstance | null = null;

  get db(): DbInstance {
    if (!this._db) {
      throw new Error("Database is not initialized. Check DATABASE_URL configuration.");
    }
    return this._db;
  }

  get isConfigured(): boolean {
    return Boolean(this._db);
  }

  get hasRealPool(): boolean {
    return Boolean(this.client);
  }

  async onModuleInit() {
    const start = performance.now();
    const cfg = loadConfig();
    if (!cfg.databaseUrl) {
      this.logger.warn(
        "DATABASE_URL is not set. Database endpoints will fail until DATABASE_URL is configured.",
      );
      return;
    }

    const useSsl =
      cfg.dbSsl ||
      cfg.databaseUrl.includes("sslmode=require") ||
      cfg.databaseUrl.includes("neon.tech") ||
      cfg.databaseUrl.includes("supabase");

    this.client = postgres(cfg.databaseUrl, {
      ...runtimeQueryLimits,
      max: cfg.dbPoolMax,
      idle_timeout: 20,
      connect_timeout: 10,
      max_lifetime: 60 * 30,
      ssl: useSsl ? "require" : false,
      prepare: false, // Safe for Supabase/Neon transaction poolers (PgBouncer)
    });

    this._db = drizzle(this.client, { schema });
    step("pool_init", start);
    this.logger.log(
      `PostgreSQL pool initialized (max=${cfg.dbPoolMax}, ssl=${useSsl}, pipeline=${this.client.options.max_pipeline}, queueTimeoutSec=${this.client.options.queue_timeout}, queryTimeoutSec=${this.client.options.query_timeout})`,
    );
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.end({ timeout: 5 });
      this.client = null;
      this._db = null;
      this.logger.log("PostgreSQL pool closed cleanly");
    }
  }

  async ping(timeoutMs = 2500): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    const isProd = loadConfig().nodeEnv === "production";
    if (!this.isConfigured) {
      return {
        ok: false,
        latencyMs: 0,
        error: isProd ? "database_unconfigured" : "DATABASE_URL not configured",
      };
    }
    const start = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.db.execute(sql`SELECT 1`),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Database ping timeout")), timeoutMs);
          timer.unref?.();
        }),
      ]);
      return { ok: true, latencyMs: Date.now() - start };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: isProd
          ? "database_unavailable"
          : err instanceof Error
            ? err.message
            : "Database ping failed",
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
