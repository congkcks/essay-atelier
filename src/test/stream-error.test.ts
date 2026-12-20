// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { apiStreamPost, ApiError } from "../lib/api";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("propagates terminal SSE errors without submitting twice", async () => {
  const request = vi.fn(
    async () =>
      new Response(
        'event: job\ndata: {"jobId":"abc"}\n\nevent: error\ndata: {"message":"timeout"}\n\n',
      ),
  );
  vi.stubGlobal("fetch", request);
  const events: string[] = [];
  await expect(
    apiStreamPost("/grading", {}, (event, data) => {
      events.push(event);
      if (event === "error") throw new ApiError(504, String(data.message));
    }),
  ).rejects.toThrow("timeout");
  expect(events).toEqual(["job", "error"]);
  expect(request).toHaveBeenCalledTimes(1);
});
