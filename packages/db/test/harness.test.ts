import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTrip, setupTestDb, type TestDbContext } from "./index";

describe("packages/db test harness", () => {
  let db: TestDbContext;

  beforeAll(async () => {
    db = await setupTestDb();
    await db.prisma.$queryRaw`SELECT 1`;
  }, 60_000);

  beforeEach(async () => {
    await db.reset();
  }, 15_000);

  afterAll(async () => {
    if (db) {
      await db.teardown();
    }
  }, 15_000);

  it("creates users, vehicles, and trips in under a second", async () => {
    const start = performance.now();
    const trip = await createTrip(db.prisma);
    const elapsedMs = performance.now() - start;

    expect(trip.status).toBe("ACTIVE");
    expect(trip.vehicleId).toBeTruthy();
    expect(trip.driverId).toBeTruthy();
    expect(elapsedMs).toBeLessThan(1000);
  }, 15_000);

  it("truncates all tables between tests", async () => {
    const userCount = await db.prisma.user.count();
    const vehicleCount = await db.prisma.vehicle.count();
    const tripCount = await db.prisma.trip.count();

    expect(userCount).toBe(0);
    expect(vehicleCount).toBe(0);
    expect(tripCount).toBe(0);
  }, 15_000);
});
