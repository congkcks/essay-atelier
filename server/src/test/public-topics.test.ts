// @vitest-environment node
import "reflect-metadata";
import { expect, it, vi } from "vitest";
import { LocalDatasetService } from "../dataset/local-dataset.service";
import type { DatabaseService } from "../db/database.service";
import { TopicsController } from "../topics/topics.controller";
import { TopicsService } from "../topics/topics.service";

it("keeps public cards and previews independent of storage and sample scans", async () => {
  const dataset = new LocalDatasetService();
  const samples = vi.spyOn(dataset, "getSampleEssaysByPromptId");
  const db = new Proxy({} as DatabaseService, {
    get() {
      throw Error("unexpected database access");
    },
  });
  const service = new TopicsService(db, dataset);
  const controller = new TopicsController(service);
  const first = await controller.cards({ limit: "12", userId: "ignored", status: "completed" });
  expect(first.items).toHaveLength(12);
  const card = first.items[0];
  expect(card.prompt.length).toBeLessThanOrEqual(300);
  for (const field of ["figure", "userProgress", "isBookmarked", "guidance"])
    expect(card).not.toHaveProperty(field);
  const preview = await controller.preview(card.id);
  expect(preview.prompt.startsWith(card.prompt)).toBe(true);
  expect((await service.getTopicById(card.id, undefined, false)).prompt).toBe(preview.prompt);
  expect(samples).not.toHaveBeenCalled();
  expect(await service.getMeta()).toBe(await service.getMeta());
});
