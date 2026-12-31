/**
 * PM2 production ecosystem configuration for EasyWrite (Essay Atelier).
 *
 * Uses CommonJS (.cjs) because package.json sets "type": "module".
 *
 * Usage:
 *   npm ci
 *   npm run build
 *   pm2 start ecosystem.config.cjs --env production
 *   pm2 save
 *
 * Environment loading:
 *   - Application secrets and settings (DATABASE_URL, JWT_SECRET,
 *     SHOPAIKEY_API_KEY, APP_URL, COOKIE_SECURE, DB_SSL, AI_*, GOOGLE_*)
 *     are loaded automatically from `.env` via `dotenv/config` at startup.
 *   - HOST=127.0.0.1 and PORT=10000 are set explicitly below so the app
 *     always binds to localhost:10000 for initial SSH-tunnel testing and
 *     Nginx reverse proxying (even if `.env` still has HOST=0.0.0.0 from
 *     an earlier Docker setup).
 */
module.exports = {
  apps: [
    {
      name: "easywrite",
      cwd: __dirname,
      script: "./dist/server/main.js",
      interpreter: "node",
      node_args: "--max-old-space-size=512",

      // Single-process modular monolith: preserves in-memory L1 grading cache,
      // rate limiter state, AI concurrency semaphore, and circuit breaker.
      exec_mode: "fork",
      instances: 1,

      autorestart: true,
      watch: false,
      max_restarts: 10,
      min_uptime: "10s",
      restart_delay: 3000,
      max_memory_restart: "650M",

      // Matches the 10s graceful shutdown drain window in server/src/main.ts
      kill_timeout: 12000,

      merge_logs: true,
      time: true,

      env: {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: 10000,
        DATASET_DIR: "auto",
        AI_TEST_PAGE_ENABLED: "false",
      },
      env_production: {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: 10000,
        DATASET_DIR: "auto",
        AI_TEST_PAGE_ENABLED: "false",
      },
    },
  ],
};
