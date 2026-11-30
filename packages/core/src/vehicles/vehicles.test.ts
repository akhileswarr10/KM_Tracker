import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTrip, createUser, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import {
  createVehicle,
  deactivateVehicle,
  getVehicle,
  listVehicles,
  updateVehicle,
} from "./index";

describe("Vehicle service (real Postgres)", () => {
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

  function makeCtx(user: { id: string; loginId: string; name: string; role: "ADMIN" | "DRIVER" }): ServiceContext {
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

  it("enforces role checks: driver gets FORBIDDEN on create, update, and deactivate", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const adminCtx = makeCtx(admin);
    const driverCtx = makeCtx(driver);

    await expect(
      createVehicle(db.prisma, driverCtx, {
        registrationNo: "KL01AA1111",
        name: "Driver Attempt",
        brand: "Tata",
        model: "Ace",
        type: "LCV",
        fuelType: "DIESEL",
        initialOdometer: 1000,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const created = await createVehicle(db.prisma, adminCtx, {
      registrationNo: "KL01AA1111",
      name: "Admin Vehicle",
      brand: "Tata",
      model: "Ace",
      type: "LCV",
      fuelType: "DIESEL",
      initialOdometer: 1000,
    });

    await expect(
      updateVehicle(db.prisma, driverCtx, created.id, { name: "Hacked" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      deactivateVehicle(db.prisma, driverCtx, created.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  }, 15_000);

  it("normalizes registrationNo, sets currentOdometer = initialOdometer, rejects duplicates, and audits before/after", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const adminCtx = makeCtx(admin);

    const created = await createVehicle(db.prisma, adminCtx, {
      registrationNo: "  kl 07 cd 2891 ",
      name: "Kochi Van",
      brand: "Maruti",
      model: "Eeco",
      type: "VAN",
      fuelType: "CNG",
      initialOdometer: 8500,
    });

    expect(created.registrationNo).toBe("KL07CD2891");
    expect(created.currentOdometer).toBe(8500);
    expect(created.initialOdometer).toBe(8500);

    // Duplicate registration rejected with field-level error
    await expect(
      createVehicle(db.prisma, adminCtx, {
        registrationNo: "KL07CD2891",
        name: "Duplicate Van",
        brand: "Maruti",
        model: "Eeco",
        type: "VAN",
        fuelType: "CNG",
        initialOdometer: 100,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
      details: { field: "registrationNo" },
    });

    const updated = await updateVehicle(db.prisma, adminCtx, created.id, {
      name: "Kochi Van Updated",
      registrationNo: "kl 07 cd 9999",
    });
    expect(updated.registrationNo).toBe("KL07CD9999");

    const detail = await getVehicle(db.prisma, adminCtx, created.id);
    expect(detail.history.length).toBe(2);
    expect(detail.history[0]?.action).toBe("VEHICLE_UPDATED");
    expect(detail.history[0]?.before).toMatchObject({ name: "Kochi Van" });
    expect(detail.history[0]?.after).toMatchObject({
      name: "Kochi Van Updated",
      registrationNo: "KL07CD9999",
    });
    expect(detail.history[1]?.action).toBe("VEHICLE_CREATED");
  }, 15_000);

  it("blocks deactivation when vehicle has an ACTIVE trip and allows it otherwise", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const adminCtx = makeCtx(admin);

    const vehicle = await createVehicle(db.prisma, adminCtx, {
      registrationNo: "KL11EF3310",
      name: "Kozhikode Pickup",
      brand: "Mahindra",
      model: "Bolero",
      type: "PICKUP",
      fuelType: "DIESEL",
      initialOdometer: 45000,
    });

    const trip = await createTrip(db.prisma, {
      vehicleId: vehicle.id,
      driverId: driver.id,
      startKm: 45000,
      status: "ACTIVE",
    });

    await expect(
      deactivateVehicle(db.prisma, adminCtx, vehicle.id),
    ).rejects.toMatchObject({ code: "VEHICLE_BUSY" });

    // Close trip, then deactivation succeeds
    await db.prisma.trip.update({
      where: { id: trip.id },
      data: { status: "CLOSED", endKm: 45050, distanceKm: 50, endedAt: new Date() },
    });

    const deactivated = await deactivateVehicle(db.prisma, adminCtx, vehicle.id);
    expect(deactivated.status).toBe("INACTIVE");

    const listed = await listVehicles(db.prisma, adminCtx, { status: "INACTIVE", q: "KL11" });
    expect(listed.items.length).toBe(1);
    expect(listed.items[0]?.inUse).toBe(false);
    expect(listed.meta.total).toBe(1);
  }, 15_000);
});
