import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

describe("App routing", () => {
  it("matches all main application routes instead of falling back to root not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    for (const path of [
      "/",
      "/topics",
      "/write",
      "/history",
      "/dashboard",
      "/practice",
      "/english-practice",
      "/grammar-checker",
      "/score-calculator",
      "/tools",
      "/settings",
      "/guide",
      "/support",
      "/policies",
      "/privacy",
      "/terms",
      "/auth",
      "/admin",
      "/ai-test",
      "/ai-playground",
      "/results/test-id",
    ]) {
      const matches = router.matchRoutes(path);
      expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
    }
  });
});
