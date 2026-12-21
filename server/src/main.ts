import "reflect-metadata";
import { traceRequest, step, middlewareDone } from "./performance";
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

const RATE_LIMITER_MAX_KEYS = 5000;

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
      if (hits.size >= RATE_LIMITER_MAX_KEYS) {
        const oldest = hits.keys().next().value;
        if (oldest) hits.delete(oldest);
      }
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

function getAllowedOrigins(appUrl: string): Set<string> {
  const hosts = new Set<string>();
  const addUrlHost = (raw?: string) => {
    if (!raw) return;
    try {
      hosts.add(new URL(raw).host.toLowerCase());
    } catch {
      // Ignore invalid URL
    }
  };
  addUrlHost(appUrl);
  addUrlHost(process.env.RENDER_EXTERNAL_URL);
  return hosts;
}

function createCsrfOriginGuard(appUrl: string) {
  const allowedHosts = getAllowedOrigins(appUrl);
  const mutatingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

  return (req: Request, res: Response, next: NextFunction) => {
    if (!mutatingMethods.has(req.method)) return next();
    if (!req.path.startsWith("/api/")) return next();
    // Skip when authenticated via explicit Authorization Bearer header
    if (req.headers.authorization?.startsWith("Bearer ")) return next();

    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
    const hasAuthCookie = Boolean(cookies?.["margin_token"] || cookies?.["margin_refresh"]);
    if (!hasAuthCookie) return next();

    const originHeader = req.headers.origin;
    if (!originHeader || typeof originHeader !== "string") return next();

    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      const forwardedHost = req.headers["x-forwarded-host"];
      const reqHostRaw =
        typeof forwardedHost === "string" ? forwardedHost.split(",")[0]?.trim() : req.headers.host;
      const reqHost = reqHostRaw?.toLowerCase();

      if (originHost === reqHost || allowedHosts.has(originHost)) {
        return next();
      }
      return res.status(403).json({
        statusCode: 403,
        code: "CSRF_ORIGIN_MISMATCH",
        message: "Yêu cầu bị từ chối do nguồn truy cập không hợp lệ.",
      });
    } catch {
      return res.status(403).json({
        statusCode: 403,
        code: "CSRF_INVALID_ORIGIN",
        message: "Origin header không hợp lệ.",
      });
    }
  };
}

async function bootstrap() {
  step("imports", 0);
  step("bootstrap");
  const cfg = loadConfig();
  const logger = new Logger("Bootstrap");

  const importsMs = performance.now();
  const app = await NestFactory.create(AppModule, {
    logger: ["error", "warn", "log"],
  });

  const modulesMs = performance.now() - importsMs;
  step("modules", importsMs);
  app.enableShutdownHooks();

  const expressApp = app.getHttpAdapter().getInstance() as express.Application;
  expressApp.set("trust proxy", 1);

  expressApp.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    next();
  });
  expressApp.use(traceRequest);
  let isShuttingDown = false;
  const aiMutationPrefixes = [
    "/api/grading/submit",
    "/api/grading/submit-stream",
    "/api/ai-lab/grade",
    "/api/ai/chat",
    "/api/tools",
  ];

  // Stop accepting new AI work once SIGTERM/SIGINT arrives
  expressApp.use((req: Request, res: Response, next: NextFunction) => {
    if (isShuttingDown && aiMutationPrefixes.some((prefix) => req.path.startsWith(prefix))) {
      return res.status(503).json({
        statusCode: 503,
        code: "SERVER_SHUTTING_DOWN",
        message: "Máy chủ đang khởi động lại, vui lòng thử lại sau ít giây.",
      });
    }
    return next();
  });

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  // Skip compression for SSE streams so chunks flush immediately without buffering
  app.use(
    compression({
      filter: (req: Request, res: Response) => {
        if (req.path === "/api/grading/submit-stream") return false;
        const accept = req.headers.accept;
        if (typeof accept === "string" && accept.includes("text/event-stream")) return false;
        const contentType = res.getHeader("Content-Type");
        if (typeof contentType === "string" && contentType.includes("text/event-stream")) {
          return false;
        }
        return compression.filter(req, res);
      },
    }),
  );
  app.use(cookieParser());
  app.use(createCsrfOriginGuard(cfg.appUrl));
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

  expressApp.use(middlewareDone);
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

  const pagesDir = path.resolve(process.cwd(), "dist/pages");
  const publicFiles = new Map<string, string>();
  if (fs.existsSync(pagesDir)) {
    for (const file of fs.readdirSync(pagesDir)) {
      if (/^[a-z0-9_-]+\.html$/.test(file))
        publicFiles.set(
          file === "index.html" ? "/" : "/" + file.slice(0, -5).replaceAll("__", "/"),
          path.join(pagesDir, file),
        );
    }
  }
  expressApp.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const normalized = req.path.toLowerCase().replace(/\/+$/, "") || "/";
    const route = normalized === "/index.html" ? "/" : normalized;
    const file = publicFiles.get(route);
    if (!file) return next();
    const alias =
      req.hostname === "www.easywrite.io.vn" || (req.hostname === "easywrite.io.vn" && !req.secure);
    if (alias || route !== req.path) {
      return res.redirect(
        308,
        (alias ? "https://easywrite.io.vn" : "") + route + req.originalUrl.slice(req.path.length),
      );
    }
    res.setHeader("Cache-Control", "no-cache");
    return res.sendFile(file);
  });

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
          if (/\.(html|xml|txt)$/.test(filePath)) {
            res.setHeader("Cache-Control", "no-cache");
          } else if (
            filePath.includes(`${path.sep}assets${path.sep}`) &&
            /-[a-zA-Z0-9_-]{8,}\.[^.]+$/.test(filePath)
          ) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          }
        },
      }),
    );
  }

  const initStart = performance.now();
  await app.init();
  step("routes_and_init", initStart);
  const initMs = performance.now() - initStart;

  // SPA fallback: NEVER serve index.html for unknown /api/* routes
  expressApp.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === "/api" || req.path.startsWith("/api/")) {
      return res.status(404).json({
        statusCode: 404,
        message: "API endpoint not found",
        path: req.path,
      });
    }
    if (["GET", "HEAD"].includes(req.method) && fs.existsSync(indexHtmlPath)) {
      const known =
        /^\/(?:admin|ai-playground|ai-test|auth|dashboard|english-practice|grammar-checker|guide|history|practice|results\/[^/]+|score-calculator|settings|support|tools|topics|write)\/?$/.test(
          req.path,
        );
      res.setHeader("X-Robots-Tag", "noindex");
      res.setHeader("Cache-Control", "private, no-store");
      if (!known) res.status(404);
      return res.sendFile(indexHtmlPath);
    }
    return next();
  });

  await app.listen(cfg.port, cfg.host);
  step("ready", 0);
  logger.log(
    JSON.stringify({ event: "startup", importsMs, modulesMs, initMs, readyMs: performance.now() }),
  );
  const missingGoogle = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI"].filter(
    (key) => !process.env[key]?.trim(),
  );
  if (missingGoogle.length) {
    logger.warn(`Google OAuth disabled. Missing: ${missingGoogle.join(", ")}`);
  }
  const startFlags = [
    `env=${cfg.nodeEnv}`,
    `db=${cfg.databaseUrl ? "configured" : "missing"}`,
    `aiKey=${cfg.shopAiKeyApiKey ? "configured" : "missing"}`,
    `jwt=${cfg.jwtSecret ? "configured" : "missing"}`,
    `dataset=${cfg.datasetDir || "auto"}`,
  ].join(" ");
  logger.log(`Margin server listening on http://${cfg.host}:${cfg.port} (${startFlags})`);

  if (cfg.nodeEnv === "production" && !cfg.jwtSecret) {
    logger.error("JWT_SECRET is missing in production. Auth endpoints will fail until configured.");
  }

  const onShutdownSignal = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.log(`Received ${signal}: draining connections and shutting down gracefully...`);
    const forceExit = setTimeout(() => {
      logger.warn("Graceful shutdown timed out; forcing exit.");
      process.exit(1);
    }, 10_000);
    forceExit.unref?.();
  };
  process.once("SIGTERM", () => onShutdownSignal("SIGTERM"));
  process.once("SIGINT", () => onShutdownSignal("SIGINT"));
}

bootstrap().catch(() => {
  step("bootstrap", 0, false);
  console.error("Failed to start server");
  process.exit(1);
});
