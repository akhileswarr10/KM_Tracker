import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";
import { startTrip } from "./index";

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

describe("Next-driver CL-5 / CL-11 / HO-1 flow (real Postgres)", () => {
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

  it("CL-5 CL-11 HO-1 returns VEHICLE_BUSY with openTrip details without confirmation, then closes old trip, opens new trip, creates handover and audits atomically", async () => {
    const driver1 = await createUser(db.prisma, { name: "Driver One", role: "DRIVER" });
    const driver2 = await createUser(db.prisma, { name: "Driver Two", role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 10000,
      currentOdometer: 10000,
    });

    const openTrip = await startTrip(db.prisma, makeCtx(driver1), {
      vehicleId: vehicle.id,
      startKm: 10000,
    });

    // Without confirmCloseOpenTripId -> VEHICLE_BUSY with openTrip details
    await expect(
      startTrip(db.prisma, makeCtx(driver2), {
        vehicleId: vehicle.id,
        startKm: 10120,
      }),
    ).rejects.toMatchObject({
      code: "VEHICLE_BUSY",
      details: {
        openTrip: {
          tripId: openTrip.id,
          driverId: driver1.id,
          driverName: "Driver One",
          startKm: 10000,
        },
      },
    });

    // With confirmation -> atomic handover
    const newTrip = await startTrip(db.prisma, makeCtx(driver2), {
      vehicleId: vehicle.id,
      startKm: 10120,
      confirmCloseOpenTripId: openTrip.id,
      handoverCondition: "MINOR_ISSUES",
      handoverNotes: "Low washer fluid",
    });

    expect(newTrip.status).toBe("ACTIVE");
    expect(newTrip.driverId).toBe(driver2.id);
    expect(newTrip.startKm).toBe(10120);

    const closedOld = await db.prisma.trip.findUnique({ where: { id: openTrip.id } });
    expect(closedOld?.status).toBe("CLOSED");
    expect(closedOld?.endKm).toBe(10120);
    expect(closedOld?.distanceKm).toBe(120);
    expect(closedOld?.closureType).toBe("NEXT_DRIVER");
    expect(closedOld?.endKmSource).toBe("NEXT_TRIP_START");
    expect(closedOld?.isVerified).toBe(false);
    expect(closedOld?.reviewStatus).toBe("PENDING");
    expect(closedOld?.reviewReason).toBe("NEXT_DRIVER_CLOSURE");

    const updatedVehicle = await db.prisma.vehicle.findUnique({ where: { id: vehicle.id } });
    expect(updatedVehicle?.currentOdometer).toBe(10120);

    const handover = await db.prisma.handoverRecord.findFirst({
      where: { closedTripId: openTrip.id, openedTripId: newTrip.id },
    });
    expect(handover).not.toBeNull();
    expect(handover?.fromDriverId).toBe(driver1.id);
    expect(handover?.toDriverId).toBe(driver2.id);
    expect(handover?.condition).toBe("MINOR_ISSUES");
    expect(handover?.notes).toBe("Low washer fluid");

    const audits = await db.prisma.auditLog.findMany({
      orderBy: { createdAt: "asc" },
    });
    const actions = audits.map((a) => a.action);
    expect(actions).toContain("TRIP_CLOSED");
    expect(actions).toContain("HANDOVER_CREATED");
    expect(actions).toContain("TRIP_STARTED");
  }, 15_000);

  it("CL-11 rolls back the entire transaction if a failure occurs after closing the open trip", async () => {
    const driver1 = await createUser(db.prisma, { role: "DRIVER" });
    const driver2 = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 5000,
      currentOdometer: 5000,
    });

    const openTrip = await startTrip(db.prisma, makeCtx(driver1), {
      vehicleId: vehicle.id,
      startKm: 5000,
    });

    await expect(
      startTrip(
        db.prisma,
        makeCtx(driver2),
        {
          vehicleId: vehicle.id,
          startKm: 5080,
          confirmCloseOpenTripId: openTrip.id,
        },
        {
          onBeforeHandoverCreate: () => {
            throw new Error("Simulated mid-transaction failure");
          },
        },
      ),
    ).rejects.toThrowError(/Simulated mid-transaction failure/);

    // Assert NOTHING persisted
    const stillOpen = await db.prisma.trip.findUnique({ where: { id: openTrip.id } });
    expect(stillOpen?.status).toBe("ACTIVE");
    expect(stillOpen?.endKm).toBeNull();

    const totalTrips = await db.prisma.trip.count();
    expect(totalTrips).toBe(1);

    const handoverCount = await db.prisma.handoverRecord.count();
    expect(handoverCount).toBe(0);

    const vehicleAfter = await db.prisma.vehicle.findUnique({ where: { id: vehicle.id } });
    expect(vehicleAfter?.currentOdometer).toBe(5000);
  }, 15_000);

  it("CL-5 TR-9 allows exactly one winner when two next drivers race to take over the same open trip", async () => {
    const driver1 = await createUser(db.prisma, { role: "DRIVER" });
    const nextDriverA = await createUser(db.prisma, { role: "DRIVER" });
    const nextDriverB = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 8000,
      currentOdometer: 8000,
    });

    const openTrip = await startTrip(db.prisma, makeCtx(driver1), {
      vehicleId: vehicle.id,
      startKm: 8000,
    });

    const results = await Promise.allSettled([
      startTrip(db.prisma, makeCtx(nextDriverA), {
        vehicleId: vehicle.id,
        startKm: 8040,
        confirmCloseOpenTripId: openTrip.id,
      }),
      startTrip(db.prisma, makeCtx(nextDriverB), {
        vehicleId: vehicle.id,
        startKm: 8045,
        confirmCloseOpenTripId: openTrip.id,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect(rejected[0]?.reason).toBeInstanceOf(AppError);
    expect((rejected[0]?.reason as AppError).code).toBe("VEHICLE_BUSY");
  }, 15_000);
});
