import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { createExpense, voidExpense } from "../expenses";
import {
  getDailyReport,
  getDriverReport,
  getExpenseReport,
  getVehicleReport,
} from "./service";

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

describe("reports service (CL-10, TR-8, EX-1, EX-3, APP_TIMEZONE)", () => {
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

  it("CL-10 / TR-8 / EX-3: mixed verified, unverified, unresolved, and voided trips produce exact buckets and totals", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1500,
    });

    const baseStart = new Date("2026-02-10T10:00:00.000Z"); // 15:30 IST on Feb 10

    // 1. Verified trip: 120 km
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 1000,
        endKm: 1120,
        distanceKm: 120,
        startedAt: baseStart,
        endedAt: new Date("2026-02-10T12:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_LIVE",
        closedById: driver.id,
        endKmSource: "DRIVER_LIVE",
        isVerified: true,
        reviewStatus: "NONE",
      },
    });

    // 2. Unverified trip: 80 km
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 1120,
        endKm: 1200,
        distanceKm: 80,
        startedAt: new Date("2026-02-10T13:00:00.000Z"),
        endedAt: new Date("2026-02-10T14:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_LATE",
        closedById: driver.id,
        endKmSource: "DRIVER_LATE",
        isVerified: false,
        reviewStatus: "PENDING",
        reviewReason: "LATE_CLOSURE",
      },
    });

    // 3. Unresolved trip (unknown end): startKm 1200, endKmUpperBound 1250 -> up to 50 km
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 1200,
        endKm: null,
        distanceKm: null,
        endKmUpperBound: 1250,
        startedAt: new Date("2026-02-10T15:00:00.000Z"),
        endedAt: new Date("2026-02-10T16:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_UNKNOWN",
        closedById: driver.id,
        endKmSource: "UNKNOWN",
        isVerified: false,
        reviewStatus: "PENDING",
        reviewReason: "UNKNOWN_END",
      },
    });

    // 4. Voided trip: 200 km -> MUST be excluded from all counts and totals
    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 1250,
        endKm: 1450,
        distanceKm: 200,
        startedAt: new Date("2026-02-10T17:00:00.000Z"),
        endedAt: new Date("2026-02-10T18:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_LIVE",
        closedById: driver.id,
        endKmSource: "DRIVER_LIVE",
        isVerified: true,
        reviewStatus: "NONE",
        voidedAt: new Date("2026-02-10T18:10:00.000Z"),
        voidedById: admin.id,
        voidReason: "Duplicate",
      },
    });

    // Expenses: 0.10 + 0.20 + voided 500.00 -> total 0.30
    await createExpense(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
      category: "FUEL",
      amount: "0.10",
      expenseDate: "2026-02-10",
    });
    await createExpense(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
      category: "OTHER",
      amount: "0.20",
      expenseDate: "2026-02-10",
    });
    const toVoid = await createExpense(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
      category: "REPAIRS",
      amount: "500.00",
      expenseDate: "2026-02-10",
    });
    await voidExpense(db.prisma, makeCtx(admin), toVoid.id, { reason: "Mistake" });

    const ctx = makeCtx(admin);
    const vReport = await getVehicleReport(db.prisma, ctx, {
      from: "2026-02-10",
      to: "2026-02-10",
    });
    expect(vReport.totals.tripCount).toBe(3);
    expect(vReport.totals.verifiedKm).toBe(120);
    expect(vReport.totals.unverifiedKm).toBe(80);
    expect(vReport.totals.unresolvedCount).toBe(1);
    expect(vReport.totals.unresolvedUpperBoundKm).toBe(50);
    expect(vReport.totals.expenseTotal).toBe("0.30");

    const dReport = await getDriverReport(db.prisma, ctx, {
      from: "2026-02-10",
      to: "2026-02-10",
    });
    expect(dReport.totals.tripCount).toBe(3);
    expect(dReport.totals.verifiedKm).toBe(120);
    expect(dReport.totals.unverifiedKm).toBe(80);
    expect(dReport.totals.unresolvedCount).toBe(1);
    expect(dReport.totals.unresolvedUpperBoundKm).toBe(50);

    const daily = await getDailyReport(db.prisma, ctx, {
      from: "2026-02-10",
      to: "2026-02-10",
      groupBy: "day",
    });
    expect(daily.rows).toHaveLength(1);
    expect(daily.rows[0]?.period).toBe("2026-02-10");
    expect(daily.rows[0]?.verifiedKm).toBe(120);

    const monthly = await getDailyReport(db.prisma, ctx, {
      groupBy: "month",
    });
    expect(monthly.rows[0]?.period).toBe("2026-02");

    const expCat = await getExpenseReport(db.prisma, ctx, { groupBy: "category" });
    expect(expCat.totalAmount).toBe("0.30");
    expect(expCat.count).toBe(2);

    const expMonth = await getExpenseReport(db.prisma, ctx, { groupBy: "month" });
    expect(expMonth.rows[0]?.key).toBe("2026-02");
    expect(expMonth.rows[0]?.totalAmount).toBe("0.30");

    const expVeh = await getExpenseReport(db.prisma, ctx, { groupBy: "vehicle" });
    expect(expVeh.totalAmount).toBe("0.30");
  }, 30_000);
});
