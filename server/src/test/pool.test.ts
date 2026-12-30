// @vitest-environment node
import { it, expect, vi } from "vitest";
import { DatabaseService, runtimeQueryLimits } from "../db/database.service";
import { StatisticsService } from "../statistics/statistics.module";
import { RecommendationsService } from "../recommendations/recommendations.module";
import { QuotaService } from "../quota/quota.module";
import type { LocalDatasetService } from "../dataset/local-dataset.service";
import postgres from "postgres";
import net from "node:net";
const frame = (tag: string, payload: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(payload.length + 4);
  return Buffer.concat([Buffer.from(tag), len, payload]);
};
const ready = frame("Z", Buffer.from("I"));
const welcome = Buffer.concat([frame("R", Buffer.alloc(4)), frame("K", Buffer.alloc(8, 1)), ready]);
const ok = Buffer.concat([frame("C", Buffer.from("SELECT 0\0")), ready]);
// Simulate a transaction pooler that stops responding to overlapping queries.
async function probe(stall: boolean, dashboard = false) {
  const delay = dashboard ? Number(process.env.TEST_PG_LATENCY_MS || 20) : 35;
  let freeze = false;
  let peak = 0;
  const clients = new Set<net.Socket>();
  const server = net.createServer((s) => {
    clients.add(s);
    s.on("error", () => {});
    s.on("close", () => clients.delete(s));
    let startup = true,
      buf = Buffer.alloc(0),
      active = 0,
      blocked = false;
    s.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 5) {
        const size = startup ? buf.readUInt32BE() : buf.readUInt32BE(1) + 1;
        if (buf.length < size) return;
        const tag = buf[0];
        buf = buf.subarray(size);
        if (startup) {
          startup = false;
          if (size === 16) return s.end();
          s.write(welcome);
          continue;
        }
        if (tag !== 81) continue;
        peak = Math.max(peak, ++active);
        if (active > 1) {
          blocked = true;
          continue;
        }
        if (stall && freeze) return;
        setTimeout(() => {
          if (!blocked && !s.destroyed) {
            active--;
            s.write(ok);
          }
        }, delay);
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const sql = postgres({
    host: "127.0.0.1",
    port: (server.address() as net.AddressInfo).port,
    user: "test",
    database: "test",
    ssl: false,
    max: 5,
    prepare: false,
    fetch_types: false,
    ...runtimeQueryLimits,
    ...(stall ? { max: 1, query_timeout: 0.3, queue_timeout: 0.1, cancel_timeout: 0.15 } : {}),
  });
  const run = () => sql.unsafe("SELECT 1").simple().execute();
  try {
    await sql.unsafe("SELECT 1").simple();

    if (dashboard) {
      await dashboardBurst(run);
      expect(peak).toBe(1);
    } else if (stall) {
      freeze = true;
      const results = await Promise.allSettled([run(), run()]);
      expect(results.map((r) => (r.status === "rejected" ? r.reason.code : "ok"))).toEqual([
        "QUERY_TIMEOUT",
        "QUEUE_TIMEOUT",
      ]);
      freeze = false;
      await run();
    } else {
      await Promise.all(Array.from({ length: 12 }, run));
      expect(peak).toBe(1);
    }
  } finally {
    await sql.end({ timeout: 0 });
    for (const c of clients) c.destroy();
    server.close();
  }
}
it("serializes queries per socket during a dashboard burst", () => probe(false));
it("bounds queue and query waits and reconnects after a silent socket", () => probe(true));

// Exercise the actual service fan-out. Each Drizzle read costs one simulated
// round trip through the real driver, returning an empty dataset.
async function dashboardBurst(run: () => PromiseLike<unknown>) {
  let reads = 0;
  const select = () => {
    const chain = {
      from: () => chain,
      where: () => chain,
      leftJoin: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      then(resolve: (rows: never[]) => void, reject: (err: unknown) => void) {
        reads++;
        return run().then(() => resolve([]), reject);
      },
    };
    return chain;
  };
  const db = {
    isConfigured: true,
    db: { select, selectDistinct: select },
  } as unknown as DatabaseService;
  const stats = new StatisticsService(db, new QuotaService(db));
  const recs = new RecommendationsService(db, stats, {} as LocalDatasetService);
  const start = performance.now();
  const dashboards = Array.from({ length: 10 }, (_, i) =>
    Promise.all([stats.getUserOverview(String(i)), recs.getRecommendations(String(i))]),
  );
  await new Promise((resolve) => setImmediate(resolve));
  // Model ten returning logins (lookup and insert) during Dashboard load.
  const loginTimes = await Promise.all(
    Array.from({ length: 10 }, async () => {
      await run();
      await run();
      return Math.round(performance.now() - start);
    }),
  );
  await Promise.all(dashboards);
  expect(reads).toBe(90);
  expect(loginTimes).toHaveLength(10);
  if (process.env.TEST_PG_LATENCY_MS)
    console.info({ reads, loginTimes, allMs: Math.round(performance.now() - start) });
}
it("handles ten concurrent dashboards and ten login query pairs", () => probe(false, true), 30000);

it("only shares pending statistics within one user and releases failed work", async () => {
  const db = { isConfigured: true } as DatabaseService;
  const stats = new StatisticsService(db, new QuotaService(db));
  const load = vi
    .spyOn(stats as unknown as { loadOverview: (id: string) => Promise<string> }, "loadOverview")
    .mockRejectedValueOnce(new Error("temporary failure"))
    .mockImplementation(async (id) => id);
  const first = stats.getUserOverview("first");
  expect(stats.getUserOverview("first")).toBe(first);
  const second = stats.getUserOverview("second");
  await expect(first).rejects.toThrow("temporary failure");
  await expect(second).resolves.toBe("second");
  await expect(stats.getUserOverview("first")).resolves.toBe("first");
  expect(load).toHaveBeenCalledTimes(3);
});
