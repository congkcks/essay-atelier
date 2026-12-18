import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { sql } from "drizzle-orm";
import * as schema from "./schema";
import { loadConfig } from "../config/env";

export type DbInstance = PostgresJsDatabase<typeof schema>;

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
      max: cfg.dbPoolMax,
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: useSsl ? "require" : false,
      prepare: false, // Safe for Supabase/Neon transaction poolers (PgBouncer)
    });

    this._db = drizzle(this.client, { schema });
    this.logger.log(`PostgreSQL pool initialized (max=${cfg.dbPoolMax}, ssl=${useSsl})`);
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.end({ timeout: 5 });
      this.client = null;
      this._db = null;
    }
  }

  async ping(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    if (!this.isConfigured) {
      return { ok: false, latencyMs: 0, error: "DATABASE_URL not configured" };
    }
    const start = Date.now();
    try {
      await this.db.execute(sql`SELECT 1`);
      return { ok: true, latencyMs: Date.now() - start };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : "Database ping failed",
      };
    }
  }
}
