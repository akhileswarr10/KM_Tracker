import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { createFuelRecord } from "../fuel";
import { endTripUnknown, startTrip } from "../trips";
import { getVehicleMileage } from "./service";

function makeCtx(user: {
  id: string;
  role: "ADMIN" | "DRIVER";
  name: string;
  loginId: string;
}): ServiceContext {
  return {
    user: {
      id: user.id,
      role: user.role,
      name: user.name,
      loginId: user.loginId,
      isActive: true,
      mustChangePassword: false,
    },
    sessionId: `sess-${user.id}`,
    requestId: `req-${user.id}`,
  };
}

describe("getVehicleMileage service (FU-8)", () => {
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
  }, 30_000);

  it("FU-8: mileage uses fuel-record readings only; unverified trip distances never affect it", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 10000,
      currentOdometer: 10000,
    });

    await createFuelRecord(
      db.prisma,
      makeCtx(driver),
      {
        vehicleId: vehicle.id,
        odometerKm: 10000,
        litres: "30.00",
        pricePerLitre: "95.00",
        tankType: "FULL",
      },
      { now: new Date("2026-02-01T08:00:00.000Z") },
    );

    // Log an unverified trip (unknown end) between the two fuel fills
    const trip = await startTrip(
      db.prisma,
      makeCtx(driver),
      { vehicleId: vehicle.id, startKm: 10100 },
      { now: new Date("2026-02-01T10:00:00.000Z") },
    );
    await endTripUnknown(db.prisma, makeCtx(driver), trip.id, {
      now: new Date("2026-02-01T14:00:00.000Z"),
    });

    await createFuelRecord(
      db.prisma,
      makeCtx(driver),
      {
        vehicleId: vehicle.id,
        odometerKm: 10450,
        litres: "30.00",
        pricePerLitre: "95.00",
        tankType: "FULL",
      },
      { now: new Date("2026-02-02T08:00:00.000Z") },
    );

    const report = await getVehicleMileage(db.prisma, makeCtx(admin), vehicle.id);
    expect(report.methodUsed).toBe("FULL_TO_FULL");
    expect(report.intervals).toHaveLength(1);
    expect(report.intervals[0]?.distanceKm).toBe(450);
    expect(report.intervals[0]?.mileageKmPerLitre).toBe(15);
    expect(report.runningMedian).toBe(15);
  }, 30_000);
});
