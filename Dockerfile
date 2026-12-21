# ==============================================================================
# Margin (Essay Atelier) — Production Multi-stage Dockerfile for Render Free
# ==============================================================================
# Single container serving built Vite SPA + NestJS REST API + SSE + static datasets
# Base image uses Debian bookworm-slim (glibc) for full compatibility with
# Vite/Rolldown/LightningCSS/Tailwind Oxide during build and stable Node 22 LTS runtime.

# ------------------------------------------------------------------------------
# Stage 1: Install all dependencies (cached by lockfile)
# ------------------------------------------------------------------------------
FROM node:22-bookworm-slim AS deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# ------------------------------------------------------------------------------
# Stage 2: Build frontend (dist/client) and NestJS backend (dist/server)
# ------------------------------------------------------------------------------
FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY vite.config.ts tsconfig.json tsconfig.server.json index.html components.json ./
COPY public ./public
COPY src ./src
COPY server/src ./server/src
# Required at Vite build time by src/routes/policies.tsx (imports ATTRIBUTION.md?url&no-inline)
COPY ielts-writing-dataset ./ielts-writing-dataset
COPY datasetwrting/resources ./datasetwrting/resources

RUN npm run build

# ------------------------------------------------------------------------------
# Stage 3: Install production-only runtime dependencies
# ------------------------------------------------------------------------------
FROM node:22-bookworm-slim AS prod-deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ------------------------------------------------------------------------------
# Stage 4: Minimal production runtime (non-root user, single Node.js process)
# ------------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=10000 \
    DATASET_DIR=auto \
    AI_TEST_PAGE_ENABLED=false \
    NODE_OPTIONS="--max-old-space-size=384"

# Runtime package metadata & production dependencies only
COPY --chown=node:node package.json ./
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules

# Compiled frontend SPA (already contains public/dataset-assets/task1/*, SVGs, social PNG)
COPY --from=build --chown=node:node /app/dist/pages ./dist/pages
COPY --from=build --chown=node:node /app/dist/client ./dist/client

# Compiled NestJS backend (includes dist/server/package.json with {"type":"commonjs"})
COPY --from=build --chown=node:node /app/dist/server ./dist/server

# Static writing datasets, sample essays, charts & licenses (NO offline-evaluation, NO scripts)
COPY --chown=node:node ielts-writing-dataset/manifest.json ielts-writing-dataset/sources.json ./ielts-writing-dataset/
COPY --chown=node:node ielts-writing-dataset/data ./ielts-writing-dataset/data
COPY --chown=node:node ielts-writing-dataset/licenses ./ielts-writing-dataset/licenses
COPY --chown=node:node datasetwrting/resources ./datasetwrting/resources
COPY --chown=node:node datasetwrting/licenses ./datasetwrting/licenses

USER node

EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "const p=process.env.PORT||10000;fetch('http://127.0.0.1:'+p+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Exec form ensures Node.js runs as PID 1 and receives SIGTERM directly for graceful shutdown
CMD ["sh", "-c", "export CONTAINER_START_MS=$(date +%s%3N) && exec node dist/server/main.js"]
