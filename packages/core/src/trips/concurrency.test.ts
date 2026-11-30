import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { setupTestDb, type TestDbContext } from "@vkm/db/test";
import { runConcurrencyScenarios } from "./concurrency-scenarios";

describe("Trip concurrency invariants (TR-2, TR-9, OD-3)", () => {
  let db: TestDbContext;

  beforeAll(async () => {
    db = await setupTestDb();
  }, 60_000);

  beforeEach(async () => {
    await db.reset();
  }, 15_000);

  afterAll(async () => {
    if (db) {
      await db.teardown();
    }
  }, 15_000);

  it("TR-2 TR-9 OD-3 enforces single winner on parallel startTrip (vehicle & driver) and parallel endTrip", async () => {
    await runConcurrencyScenarios(db);
  }, 60_000);
});
