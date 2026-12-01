import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";
import { endTripUnknown, startTrip } from "../trips";
import {
  createMaintenanceRecord,
  listMaintenanceRecords,
  updateMaintenanceRecord,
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

describe("maintenance service (MN-1, MN-2, OD-2, CL-7, AU-1)", () => {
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

  it("MN-1 / CL-7 / OD-2: creates MaintenanceRecord and Expense atomically and rolls back on failure", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const trip = await startTrip(
      db.prisma,
      makeCtx(driver),
      { vehicleId: vehicle.id, startKm: 1000 },
      { now: new Date("2026-02-01T08:00:00.000Z") },
    );
    await endTripUnknown(db.prisma, makeCtx(driver), trip.id, {
      now: new Date("2026-02-01T10:00:00.000Z"),
    });

    // Rollback test: fail after Expense is created, before MaintenanceRecord is created
    await expect(
      createMaintenanceRecord(
        db.prisma,
        makeCtx(admin),
        {
          vehicleId: vehicle.id,
          type: "Clutch repair",
          serviceDate: "2026-02-05",
          odometerKm: 1300,
          cost: "4500.00",
          expenseCategory: "REPAIRS",
        },
        {
          onBeforeMaintenanceCreate: () => {
            throw new Error("Simulated maintenance failure");
          },
        },
      ),
    ).rejects.toThrow("Simulated maintenance failure");

    expect(await db.prisma.expense.count()).toBe(0);
    expect(await db.prisma.maintenanceRecord.count()).toBe(0);

    // Succeed cleanly
    const created = await createMaintenanceRecord(
      db.prisma,
      makeCtx(admin),
      {
        vehicleId: vehicle.id,
        type: "Clutch repair",
        serviceDate: "2026-02-05",
        odometerKm: 1300,
        cost: "4500.00",
        expenseCategory: "REPAIRS",
        nextServiceKm: 1700,
      },
    );

    expect(created.cost).toBe("4500.00");
    expect(created.expenseCategory).toBe("REPAIRS");
    expect(created.dueSoon).toBe(true); // 1300 >= 1700 - 500

    const cappedTrip = await db.prisma.trip.findUniqueOrThrow({ where: { id: trip.id } });
    expect(cappedTrip.endKmUpperBound).toBe(1300);

    const updated = await updateMaintenanceRecord(db.prisma, makeCtx(admin), created.id, {
      cost: "4600.00",
      nextServiceKm: 5000,
    });
    expect(updated.cost).toBe("4600.00");
    expect(updated.dueSoon).toBe(false);

    // OD-2: reading lower than prior reading at later date is rejected
    await expect(
      createMaintenanceRecord(db.prisma, makeCtx(admin), {
        vehicleId: vehicle.id,
        type: "Oil check",
        serviceDate: "2026-02-06",
        odometerKm: 1200,
      }),
    ).rejects.toMatchObject({ code: "ODOMETER_TOO_LOW" } satisfies Partial<AppError>);

    const listed = await listMaintenanceRecords(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
    });
    expect(listed.items).toHaveLength(1);
  }, 30_000);
});
