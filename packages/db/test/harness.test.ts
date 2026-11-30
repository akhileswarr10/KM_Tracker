import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTrip, createUser, createVehicle, setupTestDb, type TestDbContext } from "./index";

describe("packages/db test harness", () => {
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

  it("creates users, vehicles, and trips in under a second", async () => {
    const start = performance.now();
    const user = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma);
    const trip = await createTrip(db.prisma, {
      vehicleId: vehicle.id,
      driverId: user.id,
      startKm: vehicle.currentOdometer,
    });
    const elapsedMs = performance.now() - start;

    expect(trip.status).toBe("ACTIVE");
    expect(trip.vehicleId).toBe(vehicle.id);
    expect(trip.driverId).toBe(user.id);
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
