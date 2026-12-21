// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { routeTree } from "@/routeTree.gen";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each(["login", "register"])("shows Google on %s and recovers after retry", async (mode) => {
  let googleEnabled = false;
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(url === "/api/auth/config" ? { databaseConfigured: true, googleEnabled } : { user: null }),
  );
  const router = createRouter({
    routeTree,
    context: { queryClient: new QueryClient() },
    history: createMemoryHistory({ initialEntries: ["/auth?mode=" + mode] }),
  });
  render(<RouterProvider router={router} />);
  const name = mode === "login" ? "Đăng nhập bằng Google" : "Đăng ký bằng Google";
  expect(await screen.findByRole("button", { name })).toBeDisabled();
  googleEnabled = true;
  fireEvent.click(await screen.findByText("Thử lại"));
  expect(await screen.findByRole("link", { name })).toHaveAttribute("href", "/api/auth/google");
});
