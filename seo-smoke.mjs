import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
const base = process.argv[2] || "http://127.0.0.1:3000";
const origin = "https://easywrite.io.vn";
async function check(path, status = 200, method = "GET") {
  const r = await fetch(base + path, { redirect: "manual", method });
  assert.equal(r.status, status, path);
  return r;
}
for (const host of ["www.easywrite.io.vn", "easywrite.io.vn"]) {
  const r = await fetch(base + "/Privacy/?ref=test", {
    redirect: "manual",
    headers: { "X-Forwarded-Host": host, "X-Forwarded-Proto": "http" },
  });
  assert.equal(r.status, 308);
  assert.equal(r.headers.get("location"), origin + "/privacy?ref=test");
}
const sitemap = await (await check("/sitemap.xml")).text();
const paths = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => {
  assert.equal(new URL(url).origin, origin);
  return new URL(url).pathname;
});
assert(paths.includes("/"));
assert((await (await check("/robots.txt")).text()).includes(origin + "/sitemap.xml"));
const links = new Set([
  "/site.webmanifest",
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/easywrite-social.png",
]);
const titles = new Set(),
  descriptions = new Set(),
  docs = new Map();
for (const path of paths) {
  const html = await (await check(path)).text();
  const doc = new JSDOM(html, { url: origin + path }).window.document;
  docs.set(path, doc);
  assert.equal(doc.querySelectorAll("h1").length, 1, path);
  assert(!doc.querySelector("meta[name=robots]")?.content.includes("noindex"));
  assert.equal(doc.querySelector("link[rel=canonical]").href, origin + path);
  assert.equal(
    doc.querySelector('meta[property="og:image"]').content,
    origin + "/easywrite-social.png",
  );
  assert(
    JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent)["@graph"]
      .length,
  );
  assert(doc.title && doc.querySelector("meta[name=description]").content);
  titles.add(doc.title);
  descriptions.add(doc.querySelector("meta[name=description]").content);
  for (const node of doc.querySelectorAll("a[href],link[href],script[src],img[src]")) {
    const u = new URL(node.href || node.src);
    if (u.origin === origin) links.add(u.pathname + u.search + u.hash);
  }
}
assert.equal(titles.size, paths.length);
assert.equal(descriptions.size, paths.length);
const home = docs.get("/");
assert(home.querySelectorAll("section").length >= 10);
assert(home.querySelector("h1").textContent.includes("IELTS Writing"));
assert(home.querySelector("img[fetchpriority=high][loading=eager]"));
for (const img of home.images) assert(img.hasAttribute("alt") && img.width && img.height, img.src);
for (const tag of home.querySelectorAll("[srcset]")) {
  for (const variant of tag.srcset.split(",")) links.add(variant.trim().split(" ")[0]);
}
const hashAsset = new URL(home.querySelector("script[type=module]").src).pathname;
assert.match((await check(hashAsset, 200, "HEAD")).headers.get("cache-control"), /immutable/);
const social = Buffer.from(await (await check("/easywrite-social.png")).arrayBuffer());
assert.equal(social.readUInt32BE(16), 1200);
assert.equal(social.readUInt32BE(20), 630);
const reachable = new Set(["/"]);
for (const path of reachable) {
  for (const a of docs.get(path).links) if (docs.has(a.pathname)) reachable.add(a.pathname);
}
assert.equal(reachable.size, paths.length);
for (const link of links) {
  const u = new URL(link, origin);
  if (u.hash && docs.has(u.pathname))
    assert(docs.get(u.pathname).getElementById(u.hash.slice(1)), link);
  await check(link, 200, "HEAD");
}
for (const p of ["/dashboard", "/auth", "/results/demo", "/history", "/settings"]) {
  assert(!paths.includes(p));
  const r = await check(p);
  assert.match(r.headers.get("x-robots-tag"), /noindex/);
  assert.match(r.headers.get("cache-control"), /no-store/);
}
await check("/api/submissions", 401);
await check("/api/missing", 404);
await check("/does-not-exist", 404);
assert.equal((await check("/PRIVACY/?x=1", 308)).headers.get("location"), "/privacy?x=1");
console.log(paths.length, "public pages,", links.size, "internal links and assets OK");
