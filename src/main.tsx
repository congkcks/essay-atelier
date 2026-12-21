import { createPortal } from "react-dom";
import { Metadata } from "./seo";
import { flowId, mark, navigateTrace } from "@/lib/auth-trace";
import { StrictMode } from "react";

import { createRoot, hydrateRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { getRouter } from "./router";
import "./styles.css";

const router = getRouter();
if (flowId) {
  mark("document.entry", 0);
  router.subscribe("onBeforeNavigate", ({ toLocation }) => {
    const page = toLocation.pathname;
    if (page === "/auth") mark("router.auth.start");
    else if (page === "/topics") navigateTrace("router.topics.start");
    else if (page === "/dashboard") mark("router.dashboard.start");
  });
  router.subscribe("onResolved", () => mark("router.resolved", 0));
  if (typeof PerformanceObserver !== "undefined")
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const url = new URL(entry.name);
        if (url.origin !== location.origin) continue;
        const match = url.pathname.match(/\/(auth|dashboard|topics|index)-[^/]+\.js$/);
        if (match)
          mark(
            match[1] + ".chunk",
            entry.startTime,
            null,
            null,
            true,
            entry.startTime + entry.duration,
          );
      }
    }).observe({ type: "resource", buffered: true });
}

const rootElement = document.getElementById("root")!;
let firstNavigation = true;
let lastPath = location.pathname;
const head = createRoot(document.createDocumentFragment());
router.subscribe("onResolved", ({ toLocation }) => {
  if (lastPath === toLocation.pathname) return;
  if (firstNavigation)
    document.head.querySelectorAll("[data-seo],meta[name=robots],title").forEach((node) => {
      node.remove();
    });
  firstNavigation = false;
  lastPath = toLocation.pathname;
  head.render(createPortal(<Metadata path={lastPath} />, document.head));
});
const app = (
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
if (rootElement.hasAttribute("data-static")) {
  // Match the server boundary tree while hydrating preloaded routes.
  router.ssr = { manifest: undefined };
  router.load().then(() => hydrateRoot(rootElement, app));
} else createRoot(rootElement).render(app);
