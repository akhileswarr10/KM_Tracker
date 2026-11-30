import { afterAll, beforeAll, describe, it } from "vitest";
import { setupTestDb, type TestDbContext } from "@vkm/db/test";
import { runConcurrencyScenarios } from "./concurrency-scenarios";

describe("Trip concurrency 50-run stress suite (TR-2, TR-9, OD-3)", () => {
  let db: TestDbContext;

  beforeAll(async () => {
    db = await setupTestDb();
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await db.teardown();
    }
  }, 30_000);

  it("TR-2 TR-9 OD-3 remains invariant-safe across 50 consecutive parallel runs", async () => {
    for (let iteration = 1; iteration <= 50; iteration++) {
      await db.reset();
      await runConcurrencyScenarios(db);
      if (iteration === 1 || iteration % 10 === 0) {
        process.stdout.write(`[stress] completed iteration ${iteration}/50\n`);
      }
    }
  }, 1_200_000);
});
