// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch, loadSessionProfile } from "../lib/api";

afterEach(() => vi.unstubAllGlobals());

it("shares one refresh when protected requests fail together", async () => {
  let refreshes = 0;
  const attempts = new Set<string>();
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/auth/refresh") {
      refreshes++;
      return Response.json({});
    }
    if (attempts.has(path)) return Response.json({ ok: true });
    attempts.add(path);
    return new Response(null, { status: 401 });
  });
  const result = await Promise.all(["a", "b", "c"].map((path) => apiFetch(path)));
  expect(result).toEqual(Array(3).fill({ ok: true }));
  expect(refreshes).toBe(1);
});

it("waits for silent refresh in me before retrying", async () => {
  let done = false;
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const mock = vi.fn(async (path: string) => {
    if (path === "/api/auth/me") {
      await pending;
      done = true;
      return Response.json({ user: { id: "test" } });
    }
    return done ? Response.json({ ok: true }) : new Response(null, { status: 401 });
  });
  vi.stubGlobal("fetch", mock);
  const profile = loadSessionProfile();
  const request = apiFetch("/api/private");
  await Promise.resolve();
  finish();
  await profile;
  expect(await request).toEqual({ ok: true });
  expect(mock.mock.calls.map(([path]) => path)).toEqual([
    "/api/auth/me",
    "/api/private",
    "/api/private",
  ]);
});
