import { Controller, Get, Module } from "@nestjs/common";
import { loadConfig } from "../config/env";
import { DatabaseService } from "../db/database.service";

const HEALTH_CACHE_TTL_MS = 10_000;

@Controller("health")
export class HealthController {
  private lastCheck: {
    expiresAt: number;
    db: { ok: boolean; latencyMs: number; error?: string };
  } | null = null;
  private inFlight: Promise<{ ok: boolean; latencyMs: number; error?: string }> | null = null;

  constructor(private readonly dbService: DatabaseService) {}

  @Get()
  async check() {
    // Lightweight health check: never calls AI provider or reads datasets.
    // Caches the DB ping briefly to avoid excessive queries from frequent probes.
    const now = Date.now();
    let db: { ok: boolean; latencyMs: number; error?: string };

    if (this.lastCheck && this.lastCheck.expiresAt > now) {
      db = this.lastCheck.db;
    } else {
      if (!this.inFlight) {
        this.inFlight = this.dbService.ping(2500).finally(() => {
          this.inFlight = null;
        });
      }
      db = await this.inFlight;
      this.lastCheck = {
        expiresAt: Date.now() + HEALTH_CACHE_TTL_MS,
        db,
      };
    }

    const isProd = loadConfig().nodeEnv === "production";
    return {
      status: db.ok ? "ok" : "degraded",
      uptimeSeconds: Math.floor(process.uptime()),
      database: isProd
        ? { ok: db.ok, latencyMs: db.latencyMs }
        : db,
      timestamp: new Date().toISOString(),
    };
  }
}

@Module({
  controllers: [HealthController],
})
export class HealthModule {}
