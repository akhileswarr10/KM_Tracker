import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFuelRecord, hashPassword, type ServiceContext } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import { createVehicleMileageHandler } from "@/lib/api/vehicle-handlers";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

async function loginBearer(db: TestDbContext, loginId: string, password: string): Promise<string> {
  const loginHandler = createLoginHandler(db.prisma, TEST_SECRET);
  const res = await loginHandler(
    new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ loginId, password, client: "mobile" }),
    }),
  );
  const json = (await res.json()) as { data: { token: string } };
  return json.data.token;
}

describe("GET /api/v1/vehicles/:id/mileage (bearer-only)", () => {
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

  it("FU-6 / FU-7: admin retrieves mileage report with approximate flag; driver gets 403", async () => {
    const passHash = await hashPassword("pass-123456");
    await createUser(db.prisma, {
      loginId: "admin_mil",
      passwordHash: passHash,
      role: "ADMIN",
    });
    const driver = await createUser(db.prisma, {
      loginId: "driver_mil",
      passwordHash: passHash,
      role: "DRIVER",
    });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 20000,
      currentOdometer: 20000,
      mileageMethod: "AUTO",
    });

    const driverCtx: ServiceContext = {
      user: {
        id: driver.id,
        role: "DRIVER",
        name: driver.name,
        loginId: driver.loginId,
        isActive: true,
        mustChangePassword: false,
      },
      sessionId: "s-1",
      requestId: "r-1",
    };

    await createFuelRecord(
      db.prisma,
      driverCtx,
      {
        vehicleId: vehicle.id,
        odometerKm: 20000,
        litres: "20.00",
        pricePerLitre: "95.00",
        tankType: "PARTIAL",
        atReserve: true,
      },
      { now: new Date("2026-02-01T08:00:00.000Z") },
    );
    await createFuelRecord(
      db.prisma,
      driverCtx,
      {
        vehicleId: vehicle.id,
        odometerKm: 20300,
        litres: "19.00",
        pricePerLitre: "95.00",
        tankType: "PARTIAL",
        atReserve: true,
      },
      { now: new Date("2026-02-02T08:00:00.000Z") },
    );

    const adminToken = await loginBearer(db, "admin_mil", "pass-123456");
    const driverToken = await loginBearer(db, "driver_mil", "pass-123456");

    const mileageHandler = createVehicleMileageHandler(db.prisma);

    const driverRes = await mileageHandler(
      new NextRequest(`http://localhost:3000/api/v1/vehicles/${vehicle.id}/mileage`, {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
      { params: Promise.resolve({ id: vehicle.id }) },
    );
    expect(driverRes.status).toBe(403);

    const adminRes = await mileageHandler(
      new NextRequest(`http://localhost:3000/api/v1/vehicles/${vehicle.id}/mileage`, {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
      { params: Promise.resolve({ id: vehicle.id }) },
    );
    expect(adminRes.status).toBe(200);
    const json = (await adminRes.json()) as {
      data: {
        methodUsed: string;
        runningMedian: number;
        intervals: Array<{ isApproximate: boolean; mileageKmPerLitre: number }>;
      };
    };
    expect(json.data.methodUsed).toBe("RESERVE_TO_RESERVE");
    expect(json.data.runningMedian).toBe(15);
    expect(json.data.intervals[0]?.isApproximate).toBe(true);
  }, 30_000);
});
