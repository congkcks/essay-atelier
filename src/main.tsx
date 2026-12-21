import { flowId, mark, navigateTrace } from "@/lib/auth-trace";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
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
createRoot(rootElement).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
