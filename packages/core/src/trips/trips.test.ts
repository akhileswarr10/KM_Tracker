import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTrip, createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { CONSTANTS_DEFAULTS } from "../config";
import { endTrip, startTrip } from "./index";

describe("Trip domain service (real Postgres)", () => {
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

  function makeCtx(user: {
    id: string;
    loginId: string;
    name: string;
    role: "ADMIN" | "DRIVER";
  }): ServiceContext {
    return {
      user: {
        ...user,
        isActive: true,
        mustChangePassword: false,
      },
      sessionId: randomUUID(),
      requestId: randomUUID(),
    };
  }

  it("TR-1 TR-3 TR-5 OD-3 CL-7 AU-1 starts trip with server time, updates currentOdometer, caps CL-7 upper bound, and audits", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    // Prior unresolved closed trip with null endKmUpperBound (CL-3 style)
    const priorUnresolved = await createTrip(db.prisma, {
      vehicleId: vehicle.id,
      driverId: driver.id,
      startKm: 950,
      endKm: null,
      distanceKm: null,
      status: "CLOSED",
      closureType: "DRIVER_UNKNOWN",
      endKmSource: "UNKNOWN",
      endKmUpperBound: null,
      reviewStatus: "PENDING",
      reviewReason: "UNKNOWN_END",
      startedAt: new Date("2026-11-29T08:00:00.000Z"),
      endedAt: new Date("2026-11-29T10:00:00.000Z"),
    });

    const serverNow = new Date("2026-11-30T09:00:00.000Z");
    const trip = await startTrip(
      db.prisma,
      makeCtx(driver),
      { vehicleId: vehicle.id, startKm: 1050, destination: "Ernakulam" },
      { now: serverNow },
    );

    expect(trip.status).toBe("ACTIVE");
    expect(trip.startedAt.getTime()).toBe(serverNow.getTime());
    expect(trip.startKm).toBe(1050);
    expect(trip.destination).toBe("Ernakulam");

    const updatedVehicle = await db.prisma.vehicle.findUnique({ where: { id: vehicle.id } });
    expect(updatedVehicle?.currentOdometer).toBe(1050);

    const updatedPrior = await db.prisma.trip.findUnique({ where: { id: priorUnresolved.id } });
    expect(updatedPrior?.endKmUpperBound).toBe(1050);

    const auditRow = await db.prisma.auditLog.findFirst({
      where: { entityId: trip.id, action: "TRIP_STARTED" },
    });
    expect(auditRow).not.toBeNull();
  }, 15_000);

  it("TR-2 TR-3 OD-2 rejects inactive vehicle, busy vehicle, busy driver, and lower startKm", async () => {
    const driver1 = await createUser(db.prisma, { role: "DRIVER" });
    const driver2 = await createUser(db.prisma, { role: "DRIVER" });
    const inactiveVehicle = await createVehicle(db.prisma, {
      status: "INACTIVE",
      initialOdometer: 1000,
      currentOdometer: 1000,
    });
    const vehicle1 = await createVehicle(db.prisma, {
      initialOdometer: 2000,
      currentOdometer: 2000,
    });
    const vehicle2 = await createVehicle(db.prisma, {
      initialOdometer: 3000,
      currentOdometer: 3000,
    });

    // TR-3 inactive vehicle
    await expect(
      startTrip(db.prisma, makeCtx(driver1), { vehicleId: inactiveVehicle.id, startKm: 1000 }),
    ).rejects.toMatchObject({ code: "VEHICLE_INACTIVE" });

    // OD-2 lower than currentOdometer
    await expect(
      startTrip(db.prisma, makeCtx(driver1), { vehicleId: vehicle1.id, startKm: 1999 }),
    ).rejects.toMatchObject({ code: "ODOMETER_TOO_LOW" });

    // Start valid trip for driver1 on vehicle1
    await startTrip(db.prisma, makeCtx(driver1), { vehicleId: vehicle1.id, startKm: 2000 });

    // TR-2 second driver on busy vehicle1 -> VEHICLE_BUSY
    await expect(
      startTrip(db.prisma, makeCtx(driver2), { vehicleId: vehicle1.id, startKm: 2000 }),
    ).rejects.toMatchObject({ code: "VEHICLE_BUSY" });

    // TR-2 driver1 already has active trip -> DRIVER_HAS_ACTIVE_TRIP
    await expect(
      startTrip(db.prisma, makeCtx(driver1), { vehicleId: vehicle2.id, startKm: 3000 }),
    ).rejects.toMatchObject({ code: "DRIVER_HAS_ACTIVE_TRIP" });
  }, 15_000);

  it("CL-1 TR-4 TR-5 OD-3 AU-1 ends live trip, calculates distanceKm, updates odometer, and audits", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const otherDriver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 5000,
      currentOdometer: 5000,
    });

    const tStart = new Date("2026-11-30T08:00:00.000Z");
    const tEnd = new Date("2026-11-30T10:30:00.000Z");

    const started = await startTrip(
      db.prisma,
      makeCtx(driver),
      { vehicleId: vehicle.id, startKm: 5000 },
      { now: tStart },
    );

    // TR-4: different driver gets FORBIDDEN
    await expect(
      endTrip(db.prisma, makeCtx(otherDriver), started.id, { endKm: 5120 }, { now: tEnd }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // TR-4: endKm < startKm gets ODOMETER_TOO_LOW
    await expect(
      endTrip(db.prisma, makeCtx(driver), started.id, { endKm: 4999 }, { now: tEnd }),
    ).rejects.toMatchObject({ code: "ODOMETER_TOO_LOW" });

    // Valid CL-1 live close
    const closed = await endTrip(
      db.prisma,
      makeCtx(driver),
      started.id,
      { endKm: 5150 },
      { now: tEnd },
    );

    expect(closed.status).toBe("CLOSED");
    expect(closed.distanceKm).toBe(150);
    expect(closed.endedAt?.getTime()).toBe(tEnd.getTime());
    expect(closed.closureType).toBe("DRIVER_LIVE");
    expect(closed.endKmSource).toBe("DRIVER_LIVE");
    expect(closed.isVerified).toBe(true);
    expect(closed.reviewStatus).toBe("NONE");

    const updatedVehicle = await db.prisma.vehicle.findUnique({ where: { id: vehicle.id } });
    expect(updatedVehicle?.currentOdometer).toBe(5150);

    // Closing already-closed trip returns TRIP_NOT_ACTIVE
    await expect(
      endTrip(db.prisma, makeCtx(driver), started.id, { endKm: 5160 }, { now: tEnd }),
    ).rejects.toMatchObject({ code: "TRIP_NOT_ACTIVE" });

    const auditRow = await db.prisma.auditLog.findFirst({
      where: { entityId: started.id, action: "TRIP_CLOSED" },
    });
    expect(auditRow).not.toBeNull();
  }, 15_000);

  it("TR-6 flags zero-distance and large-distance live closures for review", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const t0 = new Date("2026-11-30T08:00:00.000Z");
    const t1 = new Date("2026-11-30T09:00:00.000Z");

    const zeroTrip = await startTrip(
      db.prisma,
      makeCtx(driver),
      { vehicleId: vehicle.id, startKm: 1000 },
      { now: t0 },
    );
    const closedZero = await endTrip(
      db.prisma,
      makeCtx(driver),
      zeroTrip.id,
      { endKm: 1000 },
      { now: t1 },
    );
    expect(closedZero.distanceKm).toBe(0);
    expect(closedZero.isVerified).toBe(true);
    expect(closedZero.reviewStatus).toBe("PENDING");
    expect(closedZero.reviewReason).toBe("ZERO_DISTANCE");

    const largeTrip = await startTrip(
      db.prisma,
      makeCtx(driver),
      { vehicleId: vehicle.id, startKm: 1000 },
      { now: t1 },
    );
    const closedLarge = await endTrip(
      db.prisma,
      makeCtx(driver),
      largeTrip.id,
      { endKm: 1000 + CONSTANTS_DEFAULTS.ANOMALY_TRIP_KM + 1 },
      { now: new Date("2026-11-30T15:00:00.000Z") },
    );
    expect(closedLarge.reviewStatus).toBe("PENDING");
    expect(closedLarge.reviewReason).toBe("LARGE_DISTANCE");
  }, 15_000);

  it("CL-2 automatically chooses late closure (DRIVER_LATE, isVerified false, PENDING) when trip exceeds STALE_TRIP_HOURS", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const tStart = new Date("2026-11-29T06:00:00.000Z");
    const tStaleEnd = new Date(
      tStart.getTime() + (CONSTANTS_DEFAULTS.STALE_TRIP_HOURS + 1) * 60 * 60 * 1000,
    );

    const trip = await startTrip(
      db.prisma,
      makeCtx(driver),
      { vehicleId: vehicle.id, startKm: 1000 },
      { now: tStart },
    );

    const closed = await endTrip(
      db.prisma,
      makeCtx(driver),
      trip.id,
      { endKm: 1050 },
      { now: tStaleEnd },
    );
    expect(closed.status).toBe("CLOSED");
    expect(closed.closureType).toBe("DRIVER_LATE");
    expect(closed.endKmSource).toBe("DRIVER_LATE");
    expect(closed.isVerified).toBe(false);
    expect(closed.reviewStatus).toBe("PENDING");
    expect(closed.reviewReason).toBe("LATE_CLOSURE");
  }, 15_000);
});
