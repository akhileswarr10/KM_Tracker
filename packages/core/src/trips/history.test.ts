import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";
import { endTrip, getTripById, listTrips, startTrip } from "./service";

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

describe("trip history, IST boundaries, detail audit trail, and 5k pagination", () => {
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

  it("APP_TIMEZONE: filters date range around midnight IST accurately and returns closure story + audit trail", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driverA = await createUser(db.prisma, { role: "DRIVER" });
    const driverB = await createUser(db.prisma, { role: "DRIVER" });
    const v1 = await createVehicle(db.prisma, { initialOdometer: 1000, currentOdometer: 1000 });
    const v2 = await createVehicle(db.prisma, { initialOdometer: 2000, currentOdometer: 2000 });

    // 23:59:59 IST on Feb 10 = 18:29:59Z on Feb 10
    const beforeMidnight = new Date("2026-02-10T18:29:59.000Z");
    const tripBefore = await startTrip(
      db.prisma,
      makeCtx(driverA),
      { vehicleId: v1.id, startKm: 1000 },
      { now: beforeMidnight },
    );
    await endTrip(
      db.prisma,
      makeCtx(driverA),
      tripBefore.id,
      { endKm: 1040 },
      { now: new Date("2026-02-10T18:29:59.500Z") },
    );

    // 00:00:01 IST on Feb 11 = 18:30:01Z on Feb 10
    const afterMidnight = new Date("2026-02-10T18:30:01.000Z");
    const tripAfter = await startTrip(
      db.prisma,
      makeCtx(driverB),
      { vehicleId: v2.id, startKm: 2000 },
      { now: afterMidnight },
    );
    await endTrip(
      db.prisma,
      makeCtx(driverB),
      tripAfter.id,
      { endKm: 2060 },
      { now: new Date("2026-02-10T19:00:00.000Z") },
    );

    const feb11Only = await listTrips(db.prisma, makeCtx(admin), {
      from: "2026-02-11",
      to: "2026-02-11",
    });
    expect(feb11Only.items).toHaveLength(1);
    expect(feb11Only.items[0]?.id).toBe(tripAfter.id);

    // Driver isolation on listTrips & getTripById
    const driverAList = await listTrips(db.prisma, makeCtx(driverA), {
      from: "2026-02-10",
      to: "2026-02-11",
    });
    expect(driverAList.items).toHaveLength(1);
    expect(driverAList.items[0]?.id).toBe(tripBefore.id);

    await expect(
      getTripById(db.prisma, makeCtx(driverA), tripAfter.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    const detail = await getTripById(db.prisma, makeCtx(admin), tripAfter.id);
    expect(detail.closedBy?.id).toBe(driverB.id);
    expect(detail.auditTrail.map((a) => a.action)).toEqual(["TRIP_STARTED", "TRIP_CLOSED"]);
  }, 30_000);

  it("TR-1: paginates 5,000 seeded trips with server-side filters and sorting", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 50000,
    });

    const baseTime = new Date("2026-01-01T00:00:00.000Z").getTime();
    const rows = Array.from({ length: 5000 }, (_, i) => ({
      vehicleId: vehicle.id,
      driverId: driver.id,
      startKm: 1000 + i * 5,
      endKm: 1004 + i * 5,
      distanceKm: 4,
      startedAt: new Date(baseTime + i * 60_000),
      endedAt: new Date(baseTime + i * 60_000 + 30_000),
      status: "CLOSED" as const,
      closureType: "DRIVER_LIVE" as const,
      closedById: driver.id,
      endKmSource: "DRIVER_LIVE" as const,
      isVerified: true,
      reviewStatus: "NONE" as const,
    }));

    await db.prisma.trip.createMany({ data: rows });

    const pageResult = await listTrips(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
      page: 10,
      pageSize: 20,
      sort: "startedAt_desc",
    });

    expect(pageResult.meta.total).toBe(5000);
    expect(pageResult.items).toHaveLength(20);
  }, 60_000);
});
