// @vitest-environment node
import { it, expect } from "vitest";
import { runtimeQueryLimits } from "../db/database.service";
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
async function probe(stall: boolean) {
  let freeze = false;
  let peak = 0,
    clients = new Set<net.Socket>();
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
        let size = startup ? buf.readUInt32BE() : buf.readUInt32BE(1) + 1;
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
        }, 35);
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

    if (stall) {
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
