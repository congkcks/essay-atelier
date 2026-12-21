import { useLayoutEffect } from "react";

function startFlow() {
  try {
    if (sessionStorage.getItem("AUTH_PERFORMANCE_DEBUG") !== "1") return;
    const saved = sessionStorage.getItem("ew.flow");
    const id =
      saved && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(saved)
        ? saved
        : crypto.randomUUID();
    sessionStorage.setItem("ew.flow", id);
    return id;
  } catch {
    return;
  }
}
export const flowId = startFlow();
const counts = new Map<string, number>();
let navigation = 0;
export function mark(
  stage: string,
  start = performance.now(),
  requestId: string | null = null,
  status: number | null = null,
  ok = true,
  finish?: number,
) {
  if (!flowId) return;
  const count = (counts.get(stage) ?? 0) + 1;
  counts.set(stage, count);
  const end = performance.mark("ew." + stage, { startTime: finish ?? performance.now() }).startTime;
  const durationMs = performance.measure("ew." + stage, { start, end }).duration;
  console.info(
    JSON.stringify({
      event: "ew_perf",
      timestamp: new Date().toISOString(),
      flowId,
      requestId,
      stage,
      count,
      status,
      ok,
      durationMs: +durationMs.toFixed(2),
      atMs: +end.toFixed(2),
    }),
  );
}
export function navigateTrace(stage: string) {
  navigation = performance.now();
  mark(stage, navigation);
}
export function useCommit(page: string) {
  if (flowId && !counts.has(page + ".render")) mark(page + ".render", navigation);
  useLayoutEffect(() => {
    if (!flowId) return;
    const start = navigation;
    mark(page + ".commit", start);
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => mark(page + ".afterFrame", start));
    });
    return () => cancelAnimationFrame(frame);
  }, [page]);
}
export function googleClick(e: React.MouseEvent<HTMLAnchorElement>) {
  if (!flowId) return;
  const start = performance.now();
  mark("google.click", start);
  e.currentTarget.href = "/api/auth/google?flow=" + flowId;
  mark("google.navigate", start);
}
export async function tracedFetch(path: string, init: RequestInit) {
  if (!flowId || !path.startsWith("/api/")) return fetch(path, init);
  const endpoint = path.split("?")[0]!;
  const label =
    /^\/api\/auth\/(me|config|login|register|sessions|refresh|logout|logout-all|change-password)$/.test(
      endpoint,
    )
      ? endpoint
      : [
            "/api/topics",
            "/api/topics/meta",
            "/api/topics/cards",
            "/api/topics/progress",
            "/api/statistics/overview",
            "/api/recommendations",
          ].includes(endpoint)
        ? endpoint
        : "api.other";
  const requestId = crypto.randomUUID();
  const headers = new Headers(init.headers);
  headers.set("X-Request-ID", requestId);
  headers.set("X-Flow-ID", flowId);
  const start = performance.now();
  mark(label + ".start", start, requestId);
  try {
    const res = await fetch(path, { ...init, headers });
    mark(label + ".headers", start, requestId, res.status, res.ok);
    return res;
  } catch (err) {
    mark(label + ".error", start, requestId, null, false);
    throw err;
  }
}
