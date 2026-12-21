import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";

const context = new AsyncLocalStorage<Record<string, number>>();

export async function timed<T>(name: string, work: () => PromiseLike<T>): Promise<T> {
  const trace = context.getStore();
  if (!trace) return work();
  const start = performance.now();
  try {
    return await work();
  } finally {
    trace[name] = Math.round(((trace[name] ?? 0) + performance.now() - start) * 10) / 10;
  }
}

export const traceRequest: RequestHandler = (req, res, next) => {
  const start = performance.now(),
    id = randomUUID();
  const timings: Record<string, number> = {};
  res.setHeader("X-Request-ID", id);
  res.setHeader("Cache-Control", "private, no-store");
  const writeHead = res.writeHead;
  res.writeHead = function (this: typeof res, ...args: Parameters<typeof writeHead>) {
    timings.server = Math.round((performance.now() - start) * 10) / 10;
    this.setHeader(
      "Server-Timing",
      Object.entries(timings)
        .map(([name, ms]) => name + ";dur=" + ms)
        .join(", "),
    );
    return writeHead.apply(this, args);
  } as typeof writeHead;
  res.once("finish", () => {
    const total = Math.round(performance.now() - start);
    if (total >= 500 || Math.random() < 0.02 || timings.google_token !== undefined)
      console.log(
        JSON.stringify({
          event: "api_perf",
          id,
          route: req.route?.path ?? "unknown",
          status: res.statusCode,
          total,
          timings,
        }),
      );
  });
  context.run(timings, next);
};
