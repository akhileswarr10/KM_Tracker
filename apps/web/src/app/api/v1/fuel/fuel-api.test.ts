import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import {
  createCreateFuelHandler,
  createListFuelHandler,
  createUpdateFuelHandler,
  createVoidFuelHandler,
} from "@/lib/api/fuel-handlers";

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

describe("/api/v1/fuel endpoints (bearer-only)", () => {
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

  it("FU-1 / FU-2 / FU-9: idempotent POST derives 3rd field, driver sees own list, PATCH updates, driver void gets 403", async () => {
    const passHash = await hashPassword("pass-123456");
    await createUser(db.prisma, {
      loginId: "admin_fuel",
      passwordHash: passHash,
      role: "ADMIN",
    });
    await createUser(db.prisma, {
      loginId: "driver_fuel_a",
      passwordHash: passHash,
      role: "DRIVER",
    });
    await createUser(db.prisma, {
      loginId: "driver_fuel_b",
      passwordHash: passHash,
      role: "DRIVER",
    });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const adminToken = await loginBearer(db, "admin_fuel", "pass-123456");
    const driverAToken = await loginBearer(db, "driver_fuel_a", "pass-123456");
    const driverBToken = await loginBearer(db, "driver_fuel_b", "pass-123456");

    const createHandler = createCreateFuelHandler(db.prisma);
    const listHandler = createListFuelHandler(db.prisma);
    const updateHandler = createUpdateFuelHandler(db.prisma);
    const voidHandler = createVoidFuelHandler(db.prisma);

    const idemKey = randomUUID();
    const createRes = await createHandler(
      new NextRequest("http://localhost:3000/api/v1/fuel", {
        method: "POST",
        headers: {
          authorization: `Bearer ${driverAToken}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          odometerKm: 1200,
          litres: "25.00",
          pricePerLitre: "96.00",
          tankType: "FULL",
          atReserve: false,
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      data: { id: string; totalAmount: string };
    };
    expect(createdJson.data.totalAmount).toBe("2400.00");

    // Idempotent replay
    const replayRes = await createHandler(
      new NextRequest("http://localhost:3000/api/v1/fuel", {
        method: "POST",
        headers: {
          authorization: `Bearer ${driverAToken}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          odometerKm: 1200,
          litres: "25.00",
          pricePerLitre: "96.00",
          tankType: "FULL",
          atReserve: false,
        }),
      }),
    );
    expect(replayRes.status).toBe(201);
    const replayJson = (await replayRes.json()) as { data: { id: string } };
    expect(replayJson.data.id).toBe(createdJson.data.id);

    // Driver B sees 0 records; Admin sees 1 record
    const driverBList = await listHandler(
      new NextRequest("http://localhost:3000/api/v1/fuel", {
        headers: { authorization: `Bearer ${driverBToken}` },
      }),
    );
    expect(((await driverBList.json()) as { data: unknown[] }).data).toHaveLength(0);

    const adminList = await listHandler(
      new NextRequest(`http://localhost:3000/api/v1/fuel?vehicleId=${vehicle.id}`, {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(((await adminList.json()) as { data: unknown[] }).data).toHaveLength(1);

    // Driver A updates within edit window
    const patchRes = await updateHandler(
      new NextRequest(`http://localhost:3000/api/v1/fuel/${createdJson.data.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${driverAToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ litres: "26.00" }),
      }),
      { params: Promise.resolve({ id: createdJson.data.id }) },
    );
    expect(patchRes.status).toBe(200);
    expect(((await patchRes.json()) as { data: { totalAmount: string } }).data.totalAmount).toBe(
      "2496.00",
    );

    // Driver cannot void
    const driverVoidRes = await voidHandler(
      new NextRequest(`http://localhost:3000/api/v1/fuel/${createdJson.data.id}/void`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${driverAToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ reason: "Mistake" }),
      }),
      { params: Promise.resolve({ id: createdJson.data.id }) },
    );
    expect(driverVoidRes.status).toBe(403);

    // Admin voids
    const adminVoidRes = await voidHandler(
      new NextRequest(`http://localhost:3000/api/v1/fuel/${createdJson.data.id}/void`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ reason: "Wrong vehicle" }),
      }),
      { params: Promise.resolve({ id: createdJson.data.id }) },
    );
    expect(adminVoidRes.status).toBe(200);
  }, 30_000);
});
