import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";
import { endTripUnknown, startTrip } from "../trips";
import {
  createFuelRecord,
  listFuelRecords,
  resolveFuelQuantities,
  updateFuelRecord,
  voidFuelRecord,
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

describe("fuel service (FU-1, FU-2, FU-9, OD-2, OD-5, CL-7)", () => {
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

  it("FU-2: resolveFuelQuantities derives the third field from any two, rounded to 2 dp", () => {
    // Derive total: 33.33 * 90.05 = 3001.3665 -> 3001.37
    const fromLitresPrice = resolveFuelQuantities({
      litres: "33.33",
      pricePerLitre: "90.05",
    });
    expect(fromLitresPrice.totalAmount.toFixed(2)).toBe("3001.37");

    // Derive litres: 1000.00 / 94.37 = 10.59658... -> 10.60
    const fromPriceTotal = resolveFuelQuantities({
      pricePerLitre: "94.37",
      totalAmount: "1000.00",
    });
    expect(fromPriceTotal.litres.toFixed(2)).toBe("10.60");

    // Derive price: 1000.00 / 10.60 = 94.3396... -> 94.34
    const fromLitresTotal = resolveFuelQuantities({
      litres: "10.60",
      totalAmount: "1000.00",
    });
    expect(fromLitresTotal.pricePerLitre.toFixed(2)).toBe("94.34");
  });

  it("FU-1 / FU-2 / CL-7 / OD-3: creates Expense(FUEL) and FuelRecord atomically, applies CL-7, and rolls back on failure", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    // Prior unknown trip at 1000 km with null endKmUpperBound
    const trip = await startTrip(
      db.prisma,
      makeCtx(driver),
      { vehicleId: vehicle.id, startKm: 1000 },
      { now: new Date("2026-02-01T08:00:00.000Z") },
    );
    await endTripUnknown(db.prisma, makeCtx(driver), trip.id, {
      now: new Date("2026-02-01T10:00:00.000Z"),
    });

    // Rollback test: fail after Expense is created, before FuelRecord is created
    await expect(
      createFuelRecord(
        db.prisma,
        makeCtx(driver),
        {
          vehicleId: vehicle.id,
          odometerKm: 1200,
          litres: "20.00",
          pricePerLitre: "95.00",
          tankType: "FULL",
        },
        {
          now: new Date("2026-02-01T12:00:00.000Z"),
          onBeforeFuelCreate: () => {
            throw new Error("Simulated mid-transaction failure");
          },
        },
      ),
    ).rejects.toThrow("Simulated mid-transaction failure");

    expect(await db.prisma.expense.count()).toBe(0);
    expect(await db.prisma.fuelRecord.count()).toBe(0);

    // Succeed cleanly
    const created = await createFuelRecord(
      db.prisma,
      makeCtx(driver),
      {
        vehicleId: vehicle.id,
        odometerKm: 1200,
        litres: "20.00",
        pricePerLitre: "95.00",
        tankType: "FULL",
        atReserve: true,
        kmOnReserve: 14,
      },
      { now: new Date("2026-02-01T12:00:00.000Z") },
    );

    expect(created.totalAmount).toBe("1900.00");
    expect(created.atReserve).toBe(true);
    expect(created.kmOnReserve).toBe(14);

    const updatedVehicle = await db.prisma.vehicle.findUniqueOrThrow({
      where: { id: vehicle.id },
    });
    expect(updatedVehicle.currentOdometer).toBe(1200);

    const cappedTrip = await db.prisma.trip.findUniqueOrThrow({
      where: { id: trip.id },
    });
    expect(cappedTrip.endKmUpperBound).toBe(1200);
  }, 30_000);

  it("OD-2 / OD-5: driver reading lower than currentOdometer is rejected; admin can back-date between neighbours only", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    // Event 1 at T1: 1000 km; Event 2 at T3: 1500 km
    const t1 = new Date("2026-02-01T08:00:00.000Z");
    const t2 = new Date("2026-02-01T12:00:00.000Z");
    const t3 = new Date("2026-02-01T16:00:00.000Z");

    await createFuelRecord(
      db.prisma,
      makeCtx(driver),
      {
        vehicleId: vehicle.id,
        odometerKm: 1500,
        litres: "10.00",
        pricePerLitre: "100.00",
        tankType: "PARTIAL",
      },
      { now: t3 },
    );

    // Driver cannot log a lower reading (1200 < 1500)
    await expect(
      createFuelRecord(
        db.prisma,
        makeCtx(driver),
        {
          vehicleId: vehicle.id,
          odometerKm: 1200,
          litres: "10.00",
          pricePerLitre: "100.00",
          tankType: "PARTIAL",
        },
        { now: new Date("2026-02-01T18:00:00.000Z") },
      ),
    ).rejects.toMatchObject({ code: "ODOMETER_TOO_LOW" } satisfies Partial<AppError>);

    // Admin back-dated at T2 (between initial 1000 at creation and 1500 at T3) with 1250 succeeds
    const backdated = await createFuelRecord(
      db.prisma,
      makeCtx(admin),
      {
        vehicleId: vehicle.id,
        odometerKm: 1250,
        filledAt: t2.toISOString(),
        litres: "12.00",
        pricePerLitre: "100.00",
        tankType: "FULL",
      },
      { now: new Date("2026-02-02T09:00:00.000Z") },
    );
    expect(backdated.odometerKm).toBe(1250);

    // Admin back-dated at T1 (before T2 1250) with 1300 (> next reading 1250) is rejected
    await expect(
      createFuelRecord(
        db.prisma,
        makeCtx(admin),
        {
          vehicleId: vehicle.id,
          odometerKm: 1300,
          filledAt: t1.toISOString(),
          litres: "5.00",
          pricePerLitre: "100.00",
          tankType: "PARTIAL",
        },
        { now: new Date("2026-02-02T09:00:00.000Z") },
      ),
    ).rejects.toMatchObject({ code: "ODOMETER_OUT_OF_RANGE" } satisfies Partial<AppError>);
  }, 30_000);

  it("FU-9 / AU-1: driver edits within DRIVER_EDIT_WINDOW_HOURS, blocked after; admin edits and voids", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const created = await createFuelRecord(db.prisma, makeCtx(driver), {
      vehicleId: vehicle.id,
      odometerKm: 1100,
      litres: "10.00",
      pricePerLitre: "100.00",
      tankType: "FULL",
    });

    // Within window (createdAt + 1h) -> driver edit succeeds
    const oneHourLater = new Date(new Date(created.createdAt).getTime() + 60 * 60 * 1000);
    const editedByDriver = await updateFuelRecord(
      db.prisma,
      makeCtx(driver),
      created.id,
      { litres: "11.00" },
      { now: oneHourLater },
    );
    expect(editedByDriver.totalAmount).toBe("1100.00");

    // Past 24h window (createdAt + 25h) -> driver edit returns FORBIDDEN
    const twentyFiveHoursLater = new Date(
      new Date(created.createdAt).getTime() + 25 * 60 * 60 * 1000,
    );
    await expect(
      updateFuelRecord(
        db.prisma,
        makeCtx(driver),
        created.id,
        { litres: "12.00" },
        { now: twentyFiveHoursLater },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    // Admin can still edit and void
    const editedByAdmin = await updateFuelRecord(
      db.prisma,
      makeCtx(admin),
      created.id,
      { litres: "12.00" },
      { now: twentyFiveHoursLater },
    );
    expect(editedByAdmin.totalAmount).toBe("1200.00");

    await voidFuelRecord(db.prisma, makeCtx(admin), created.id, {
      reason: "Test void",
    });

    const listed = await listFuelRecords(db.prisma, makeCtx(admin));
    expect(listed.items).toHaveLength(0);

    const linkedExpense = await db.prisma.expense.findUniqueOrThrow({
      where: { id: created.expenseId },
    });
    expect(linkedExpense.voidedAt).not.toBeNull();
  }, 30_000);
});
