import { Controller, Get, Module } from "@nestjs/common";
import { DatabaseService } from "../db/database.service";

@Controller("health")
export class HealthController {
  constructor(private readonly dbService: DatabaseService) {}

  @Get()
  async check() {
    // Lightweight health check: never calls AI provider!
    const db = await this.dbService.ping();
    return {
      status: db.ok ? "ok" : "degraded",
      uptimeSeconds: Math.floor(process.uptime()),
      database: db,
      timestamp: new Date().toISOString(),
    };
  }
}

@Module({
  controllers: [HealthController],
})
export class HealthModule {}
