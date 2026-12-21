import { it, expect, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
it.skipIf(!existsSync("dist/pages/index.html"))(
  "hydrates built home and switches metadata on navigation",
  async () => {
    const html = readFileSync("dist/pages/index.html", "utf8");
    const doc = new DOMParser().parseFromString(html, "text/html");
    document.documentElement.classList.add("dark");
    document.head.innerHTML = doc.head.innerHTML;
    document.body.innerHTML = doc.body.innerHTML;
    window.scrollTo = vi.fn();
    const before = document.querySelector("h1");
    const errors = vi.spyOn(console, "error");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 401 })),
    );
    try {
      await import("../main");
      await vi.waitFor(() => expect(fetch).toHaveBeenCalled(), { timeout: 4000 });
      expect(document.querySelector("h1")).toBe(before);
      expect(errors.mock.calls.map((c) => String(c[0])).join(" ")).not.toMatch(/hydrat/i);
      document.querySelector<HTMLAnchorElement>('a[href="/privacy"]')!.click();
      await vi.waitFor(() =>
        expect(document.querySelector<HTMLLinkElement>("link[rel=canonical]")?.href).toBe(
          "https://easywrite.io.vn/privacy",
        ),
      );
      expect(document.querySelectorAll("title")).toHaveLength(1);
    } finally {
      errors.mockRestore();
      vi.unstubAllGlobals();
    }
  },
  30000,
);
