import "dotenv/config";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID, createHmac } from "node:crypto";
import { tracingChannel } from "node:diagnostics_channel";
import type { RequestHandler } from "express";

const debug = process.env.AUTH_PERFORMANCE_DEBUG === "1";
const bootId = randomUUID();
type Trace = {
  requestId: string;
  flowId?: string;
  timings: Record<string, number>;
  failed?: boolean;
  start: number;
  route: string;
};
const context = new AsyncLocalStorage<Trace | undefined>();
const round = (n: number) => Math.round(n * 100) / 100;
function emit(
  stage: string,
  durationMs: number,
  ok = true,
  t = context.getStore(),
  status: number | null = null,
) {
  if (debug)
    console.info(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        bootId,
        uptimeMs: round(process.uptime() * 1000),
        requestId: t?.requestId ?? null,
        flowId: t?.flowId ?? null,
        route: t?.route,
        stage,
        durationMs: round(durationMs),
        status,
        ok,
      }),
    );
}
export function step(stage: string, start = performance.now(), ok = true) {
  record(stage, performance.now() - start, ok);
}
function record(stage: string, ms: number, ok = true) {
  const t = context.getStore();
  if (t) t.timings[stage] = round((t.timings[stage] ?? 0) + ms);
  emit(stage, ms, ok);
}
export function syncStep<T>(stage: string, work: () => T): T {
  const start = performance.now();
  try {
    const result = work();
    step(stage, start);
    return result;
  } catch (error) {
    step(stage, start, false);
    throw error;
  }
}
export async function timed<T>(name: string, work: () => PromiseLike<T>): Promise<T> {
  if (!debug && !context.getStore()) return work();
  const start = performance.now();
  try {
    const result = await work();
    step(name, start);
    return result;
  } catch (error) {
    step(name, start, false);
    throw error;
  }
}
export function failedRedirect() {
  const t = context.getStore();
  if (t) t.failed = true;
}
const uuid = (x: unknown) =>
  typeof x === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x)
    ? x
    : undefined;
// Bind optional diagnostics to the existing random CSRF state. Never use these fields for authorization.
export function traceSuffix(state: string, key: string) {
  const id = context.getStore()?.flowId;
  return debug && id && key
    ? "." +
        id +
        "." +
        createHmac("sha256", key)
          .update("trace:" + state + ":" + id)
          .digest("hex")
    : "";
}
export function restoreFlow(state: string, id: string, sig: string, key: string) {
  const t = context.getStore();
  if (
    debug &&
    t &&
    uuid(id) &&
    key &&
    createHmac("sha256", key)
      .update("trace:" + state + ":" + id)
      .digest("hex") === sig
  )
    t.flowId = id;
}
export const traceRequest: RequestHandler = (req, res, next) => {
  const api = req.path.startsWith("/api/");
  const google = req.path === "/api/auth/google";
  const callback = req.path === "/api/auth/google/callback";
  const t: Trace = {
    start: performance.now(),
    requestId: uuid(req.get("X-Request-ID")) ?? randomUUID(),
    flowId: callback ? undefined : uuid(google ? req.query.flow : req.get("X-Flow-ID")),
    route: google ? "google" : callback ? "callback" : api ? "api" : "document_or_asset",
    timings: {},
  };
  res.setHeader("X-Request-ID", t.requestId);
  if (api) res.setHeader("Cache-Control", "private, no-store");
  if (!api && !debug) return next();
  const writeHead = res.writeHead;
  res.writeHead = function (this: typeof res, ...args: Parameters<typeof writeHead>) {
    t.timings.server = round(performance.now() - t.start);
    this.setHeader(
      "Server-Timing",
      Object.entries(t.timings)
        .map(([k, v]) => k + ";dur=" + v)
        .join(", "),
    );
    return writeHead.apply(this, args);
  } as typeof writeHead;
  res.once("close", () => {
    const total = performance.now() - t.start;
    if (api && typeof req.route?.path === "string" && !req.route.path.includes("?"))
      t.route = req.route.path;
    emit(
      "http.complete",
      total,
      res.writableFinished && res.statusCode < 400 && !t.failed,
      t,
      res.statusCode,
    );
    if (
      !debug &&
      api &&
      (total >= 500 || Math.random() < 0.02 || t.timings.google_token !== undefined)
    )
      console.info(
        JSON.stringify({
          event: "api_perf",
          id: t.requestId,
          route: t.route,
          status: res.statusCode,
          total: round(total),
          timings: t.timings,
        }),
      );
  });
  context.run(t, () => {
    emit("http.receive", 0);
    next();
  });
};
export const middlewareDone: RequestHandler = (_req, _res, next) => {
  const t = context.getStore();
  if (t) step("middleware", t.start);
  next();
};

if (debug) {
  const container = Number(process.env.CONTAINER_START_MS);
  if (container) emit("container_to_node", performance.timeOrigin - container);
  emit("node_import", performance.now());
  // Pool callbacks may run on another request's socket. Keep the submitting context.
  for (const kind of ["query", "connect", "transaction"]) {
    const active = new WeakMap<object, { t?: Trace; start: number }>();
    tracingChannel("postgres:" + kind).subscribe({
      end() {},
      asyncStart() {},
      error() {},
      start(msg) {
        active.set(msg as object, { t: context.getStore(), start: performance.now() });
      },
      asyncEnd(msg) {
        const x = msg as {
          sent?: number;
          queued?: number;
          complete?: number;
          error?: { code?: string };
        };
        const span = active.get(x);
        if (!span) return;
        context.run(span.t, () => {
          if (x.sent != null && x.queued != null) record("pg_queue_to_send", x.sent - x.queued);
          const code = x.error?.code;
          if (
            code &&
            ["55P03", "40P01", "57014", "CONNECT_TIMEOUT", "QUERY_TIMEOUT"].includes(code)
          )
            step("pg_" + code, span.start, false);
          record(
            "pg_" + kind,
            (x.complete ?? performance.now()) - (x.sent ?? span.start),
            !x.error,
          );
        });
      },
    });
  }
}
