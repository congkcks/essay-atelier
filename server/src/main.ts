import "reflect-metadata";
import fs from "node:fs";
import path from "node:path";
import { Logger, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import compression from "compression";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { loadConfig } from "./config/env";

function createSimpleRateLimiter(windowMs: number, maxRequests: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  // Periodic cleanup to keep RAM bounded on Render Free
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, windowMs);
  timer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || "unknown"}:${req.baseUrl || req.path}`;
    const now = Date.now();
    const cur = hits.get(key);
    if (!cur || cur.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    cur.count++;
    if (cur.count > maxRequests) {
      return res.status(429).json({
        statusCode: 429,
        code: "RATE_LIMITED",
        message: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít giây.",
      });
    }
    return next();
  };
}

async function bootstrap() {
  const cfg = loadConfig();
  const logger = new Logger("Bootstrap");

  const app = await NestFactory.create(AppModule, {
    logger: cfg.nodeEnv === "production" ? ["error", "warn", "log"] : ["error", "warn", "log"],
  });

  const expressApp = app.getHttpAdapter().getInstance() as express.Application;
  expressApp.set("trust proxy", 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: "256kb" }));
  app.use(express.urlencoded({ extended: true, limit: "256kb" }));

  // Lightweight per-IP rate limiting for auth and AI grading endpoints
  expressApp.use("/api/auth/login", createSimpleRateLimiter(60_000, 20));
  expressApp.use("/api/auth/register", createSimpleRateLimiter(60_000, 10));
  expressApp.use("/api/grading/submit", createSimpleRateLimiter(60_000, 20));
  expressApp.use("/api/grading/submit-stream", createSimpleRateLimiter(60_000, 20));
  expressApp.use("/api/ai-lab/grade", createSimpleRateLimiter(60_000, 20));
  expressApp.use("/api/ai/chat", createSimpleRateLimiter(60_000, 30));
  expressApp.use("/api/tools", createSimpleRateLimiter(60_000, 25));

  app.setGlobalPrefix("api");
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Serve static frontend build on Render Free / production (or if dist/client exists)
  const clientDistDir = path.resolve(process.cwd(), "dist/client");
  const indexHtmlPath = path.join(clientDistDir, "index.html");
  const publicAssetsDir = path.resolve(process.cwd(), "public");
  const datasetChartsDir = path.resolve(process.cwd(), "datasetwrting/resources/charts");

  if (fs.existsSync(datasetChartsDir)) {
    expressApp.use(
      "/dataset-assets/charts",
      express.static(datasetChartsDir, {
        maxAge: "30d",
      }),
    );
  }

  if (fs.existsSync(publicAssetsDir)) {
    expressApp.use(
      "/dataset-assets",
      express.static(path.join(publicAssetsDir, "dataset-assets"), {
        maxAge: "7d",
      }),
    );
  }

  if (fs.existsSync(indexHtmlPath)) {
    expressApp.use(
      express.static(clientDistDir, {
        index: false,
        maxAge: "7d",
        setHeaders(res, filePath) {
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-cache");
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          }
        },
      }),
    );
  }

  await app.init();

  // SPA fallback: NEVER serve index.html for unknown /api/* routes
  expressApp.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === "/api" || req.path.startsWith("/api/")) {
      return res.status(404).json({
        statusCode: 404,
        message: "API endpoint not found",
        path: req.path,
      });
    }
    if (req.method === "GET" && fs.existsSync(indexHtmlPath)) {
      res.setHeader("Cache-Control", "no-cache");
      return res.sendFile(indexHtmlPath);
    }
    return next();
  });

  await app.listen(cfg.port, cfg.host);
  logger.log(`Essay Atelier server listening on http://${cfg.host}:${cfg.port} (${cfg.nodeEnv})`);
}

bootstrap().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
