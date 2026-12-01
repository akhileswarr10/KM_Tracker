import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "@vkm/db";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";
import { getDriverDashboard } from "./driver";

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

describe("driver dashboard", () => {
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

  it("rejects non-driver roles with FORBIDDEN", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    await expect(
      getDriverDashboard(db.prisma, makeCtx(admin)),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);
  });

  it("returns active trip, stale prompt, today/month km, recent trips, and recent fuel isolated to driver", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER", name: "Suresh" });
    const otherDriver = await createUser(db.prisma, { role: "DRIVER", name: "Other" });
    const now = new Date("2026-06-15T06:00:00.000Z"); // 11:30 IST

    const vehicle = await createVehicle(db.prisma, {
      registrationNo: "KL07BB2002",
      initialOdometer: 5000,
      currentOdometer: 5300,
    });

    // Stale active trip (20h ago)
    const activeTrip = await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 5300,
        startedAt: new Date(now.getTime() - 20 * 60 * 60 * 1000),
        status: "ACTIVE",
        destination: "Thrissur",
      },
    });

    // Verified trip today
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 5000,
        endKm: 5090,
        distanceKm: 90,
        startedAt: new Date("2026-06-15T01:00:00.000Z"),
        endedAt: new Date("2026-06-15T02:30:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_LIVE",
        isVerified: true,
        reviewStatus: "NONE",
      },
    });

    // Unverified trip earlier this month
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 5090,
        endKm: 5150,
        distanceKm: 60,
        startedAt: new Date("2026-06-03T04:00:00.000Z"),
        endedAt: new Date("2026-06-03T06:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_LATE",
        isVerified: false,
        reviewStatus: "PENDING",
      },
    });

    // Other driver's trip (must not appear)
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: otherDriver.id,
        startKm: 5150,
        endKm: 5250,
        distanceKm: 100,
        startedAt: new Date("2026-06-15T02:00:00.000Z"),
        endedAt: new Date("2026-06-15T03:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_LIVE",
        isVerified: true,
      },
    });

    // Fuel entry by driver
    const fuelExp = await db.prisma.expense.create({
      data: {
        vehicleId: vehicle.id,
        category: "FUEL",
        amount: new Prisma.Decimal("2000.00"),
        expenseDate: new Date("2026-06-14T00:00:00.000Z"),
        addedById: driver.id,
      },
    });
    await db.prisma.fuelRecord.create({
      data: {
        vehicleId: vehicle.id,
        expenseId: fuelExp.id,
        recordedById: driver.id,
        filledAt: new Date("2026-06-14T09:00:00.000Z"),
        odometerKm: 5200,
        litres: new Prisma.Decimal("20.000"),
        pricePerLitre: new Prisma.Decimal("100.00"),
        tankType: "FULL",
        atReserve: false,
      },
    });

    const result = await getDriverDashboard(db.prisma, makeCtx(driver), now);

    expect(result.driverName).toBe("Suresh");
    expect(result.activeTrip).toMatchObject({
      id: activeTrip.id,
      registrationNo: "KL07BB2002",
      startKm: 5300,
      isStale: true,
    });
    expect(result.staleTripPrompt).toMatchObject({
      tripId: activeTrip.id,
      registrationNo: "KL07BB2002",
      hoursOpen: 20,
    });
    expect(result.kmToday).toEqual({
      verifiedKm: 90,
      unverifiedKm: 0,
      unresolvedCount: 0,
      unresolvedUpperBoundKm: 0,
    });
    expect(result.kmThisMonth).toEqual({
      verifiedKm: 90,
      unverifiedKm: 60,
      unresolvedCount: 0,
      unresolvedUpperBoundKm: 0,
    });
    expect(result.recentTrips).toHaveLength(2);
    expect(result.recentTrips[0]!.distanceKm).toBe(90);
    expect(result.recentTrips[1]!.isVerified).toBe(false);
    expect(result.recentFuel).toHaveLength(1);
    expect(result.recentFuel[0]).toMatchObject({
      registrationNo: "KL07BB2002",
      litres: "20.00",
      totalAmount: "2000.00",
    });
  });
});
