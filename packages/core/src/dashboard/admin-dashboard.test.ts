import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "@vkm/db";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { getAdminDashboard } from "./admin";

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

describe("admin dashboard (CL-10, N+1 guard)", () => {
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

  it("returns zeroed ledger and null median when database has no vehicles or trips", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const now = new Date("2026-06-15T06:00:00.000Z"); // 11:30 IST

    const result = await getAdminDashboard(db.prisma, makeCtx(admin), now);

    expect(result.activeVehicleCount).toBe(0);
    expect(result.onRoadNow).toEqual([]);
    expect(result.attention).toEqual({
      pendingReviews: 0,
      staleTrips: 0,
      openIssues: 0,
      servicesDue: 0,
      documentsExpiring: 0,
    });
    expect(result.kmToday).toEqual({
      verifiedKm: 0,
      unverifiedKm: 0,
      unresolvedCount: 0,
      unresolvedUpperBoundKm: 0,
    });
    expect(result.kmThisMonth).toEqual({
      verifiedKm: 0,
      unverifiedKm: 0,
      unresolvedCount: 0,
      unresolvedUpperBoundKm: 0,
    });
    expect(result.expensesThisMonth).toEqual({
      totalAmount: "0.00",
      count: 0,
      byCategory: [],
    });
    expect(result.fleetMileageMedianKmPerLitre).toBeNull();
    expect(result.monthlyKmSeries).toHaveLength(6);
    expect(result.monthlyKmSeries.every((m) => m.verifiedKm === 0 && m.unverifiedKm === 0)).toBe(true);
  });

  it("aggregates single-vehicle active trip, attention counts, CL-10 buckets, expenses, and mileage median", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER", name: "Raju" });
    const now = new Date("2026-06-15T06:00:00.000Z"); // 2026-06-15 11:30 IST

    const vehicle = await createVehicle(db.prisma, {
      registrationNo: "KL07AA1001",
      currentOdometer: 10600,
      initialOdometer: 10000,
    });
    await db.prisma.vehicle.update({
      where: { id: vehicle.id },
      data: {
        insuranceExpiry: new Date("2026-06-25T00:00:00.000Z"), // within 30 days
      },
    });

    // 1. Stale ACTIVE trip (started 20 hours ago)
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 10600,
        startedAt: new Date(now.getTime() - 20 * 60 * 60 * 1000),
        status: "ACTIVE",
        destination: "Kochi Port",
      },
    });

    // 2. Closed verified trip today
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 10000,
        endKm: 10120,
        distanceKm: 120,
        startedAt: new Date("2026-06-15T01:00:00.000Z"), // 06:30 IST today
        endedAt: new Date("2026-06-15T03:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_LIVE",
        isVerified: true,
        reviewStatus: "NONE",
      },
    });

    // 3. Closed unverified trip earlier this month (pending review)
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 10120,
        endKm: 10200,
        distanceKm: 80,
        startedAt: new Date("2026-06-05T05:00:00.000Z"),
        endedAt: new Date("2026-06-05T07:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_LATE",
        isVerified: false,
        reviewStatus: "PENDING",
      },
    });

    // 4. Unresolved trip today (endKm null, upper bound 10250 => up to 50 km)
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 10200,
        endKm: null,
        distanceKm: null,
        endKmUpperBound: 10250,
        startedAt: new Date("2026-06-15T04:00:00.000Z"),
        endedAt: new Date("2026-06-15T05:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_UNKNOWN",
        isVerified: false,
        reviewStatus: "PENDING",
      },
    });

    // 5. Voided trip (must be excluded)
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 10250,
        endKm: 10999,
        distanceKm: 749,
        startedAt: new Date("2026-06-15T04:30:00.000Z"),
        endedAt: new Date("2026-06-15T05:00:00.000Z"),
        status: "CLOSED",
        isVerified: true,
        voidedAt: now,
        voidedById: admin.id,
        voidReason: "Duplicate",
      },
    });

    // 6. Open vehicle issue
    await db.prisma.vehicleIssue.create({
      data: {
        vehicleId: vehicle.id,
        reportedById: driver.id,
        title: "Headlight dim",
        description: "Left beam is weak",
        status: "OPEN",
      },
    });

    // 7. Maintenance due soon (currentOdometer 10600 >= 11000 - 500)
    await db.prisma.maintenanceRecord.create({
      data: {
        vehicleId: vehicle.id,
        type: "Oil change",
        serviceDate: new Date("2026-05-01T00:00:00.000Z"),
        odometerKm: 9000,
        nextServiceKm: 11000,
        createdById: admin.id,
      },
    });

    // 8. Expenses this month + fuel fills for mileage (450 km / 30 L = 15 km/L)
    const exp1 = await db.prisma.expense.create({
      data: {
        vehicleId: vehicle.id,
        category: "FUEL",
        amount: new Prisma.Decimal("3000.00"),
        expenseDate: new Date("2026-06-10T00:00:00.000Z"),
        addedById: driver.id,
      },
    });
    const exp2 = await db.prisma.expense.create({
      data: {
        vehicleId: vehicle.id,
        category: "FUEL",
        amount: new Prisma.Decimal("2850.00"),
        expenseDate: new Date("2026-06-14T00:00:00.000Z"),
        addedById: driver.id,
      },
    });
    await db.prisma.expense.create({
      data: {
        vehicleId: vehicle.id,
        category: "OTHER",
        amount: new Prisma.Decimal("400.00"),
        expenseDate: new Date("2026-06-12T00:00:00.000Z"),
        addedById: admin.id,
      },
    });

    await db.prisma.fuelRecord.create({
      data: {
        vehicleId: vehicle.id,
        expenseId: exp1.id,
        recordedById: driver.id,
        filledAt: new Date("2026-06-10T08:00:00.000Z"),
        odometerKm: 10000,
        litres: new Prisma.Decimal("30.000"),
        pricePerLitre: new Prisma.Decimal("100.00"),
        tankType: "FULL",
        atReserve: false,
      },
    });
    await db.prisma.fuelRecord.create({
      data: {
        vehicleId: vehicle.id,
        expenseId: exp2.id,
        recordedById: driver.id,
        filledAt: new Date("2026-06-14T08:00:00.000Z"),
        odometerKm: 10450,
        litres: new Prisma.Decimal("30.000"),
        pricePerLitre: new Prisma.Decimal("95.00"),
        tankType: "FULL",
        atReserve: false,
      },
    });

    const result = await getAdminDashboard(db.prisma, makeCtx(admin), now);

    expect(result.activeVehicleCount).toBe(1);
    expect(result.onRoadNow).toHaveLength(1);
    expect(result.onRoadNow[0]).toMatchObject({
      registrationNo: "KL07AA1001",
      driverName: "Raju",
      startKm: 10600,
      destination: "Kochi Port",
      isStale: true,
    });
    expect(result.attention).toEqual({
      pendingReviews: 2,
      staleTrips: 1,
      openIssues: 1,
      servicesDue: 1,
      documentsExpiring: 1,
    });
    expect(result.kmToday).toEqual({
      verifiedKm: 120,
      unverifiedKm: 0,
      unresolvedCount: 1,
      unresolvedUpperBoundKm: 50,
    });
    expect(result.kmThisMonth).toEqual({
      verifiedKm: 120,
      unverifiedKm: 80,
      unresolvedCount: 1,
      unresolvedUpperBoundKm: 50,
    });
    expect(result.expensesThisMonth).toEqual({
      totalAmount: "6250.00",
      count: 3,
      byCategory: [
        { category: "FUEL", count: 2, totalAmount: "5850.00" },
        { category: "OTHER", count: 1, totalAmount: "400.00" },
      ],
    });
    expect(result.fleetMileageMedianKmPerLitre).toBe(15);
  });

  it("N+1 guard: 200 vehicles execute a fixed query count (<= 8 queries)", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const now = new Date("2026-06-15T06:00:00.000Z");

    const drivers = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        createUser(db.prisma, {
          role: "DRIVER",
          name: `Fleet Driver ${i + 1}`,
        }),
      ),
    );

    await db.prisma.vehicle.createMany({
      data: Array.from({ length: 200 }, (_, i) => ({
        registrationNo: `KL07ZZ${String(i + 1).padStart(4, "0")}`,
        name: `Vehicle ${i + 1}`,
        brand: "Tata",
        model: "Ace",
        type: "TRUCK",
        fuelType: "DIESEL",
        initialOdometer: 1000,
        currentOdometer: 1200,
        status: "ACTIVE" as const,
      })),
    });

    const vehicles = await db.prisma.vehicle.findMany({
      select: { id: true },
      take: 25,
    });
    await db.prisma.trip.createMany({
      data: vehicles.map((v, i) => ({
        vehicleId: v.id,
        driverId: drivers[i]!.id,
        startKm: 1200 + i,
        startedAt: now,
        status: "ACTIVE" as const,
      })),
    });

    let queryCount = 0;
    const countedPrisma = db.prisma.$extends({
      query: {
        $allOperations({ args, query }) {
          queryCount += 1;
          return query(args);
        },
      },
    }) as unknown as typeof db.prisma;

    const result = await getAdminDashboard(countedPrisma, makeCtx(admin), now);

    expect(result.activeVehicleCount).toBe(200);
    expect(result.onRoadNow).toHaveLength(25);
    expect(queryCount).toBeLessThanOrEqual(8);
  }, 30_000);
});
