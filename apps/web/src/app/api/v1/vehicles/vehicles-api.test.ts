import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import {
  createAvailableVehiclesHandler,
  createCreateVehicleHandler,
  createDeactivateVehicleHandler,
  createGetVehicleHandler,
  createListVehiclesHandler,
  createUpdateVehicleHandler,
} from "@/lib/api/vehicle-handlers";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

async function loginAs(
  db: TestDbContext,
  loginId: string,
  password: string,
): Promise<string> {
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

describe("/api/v1/vehicles endpoints (real Postgres + bearer auth)", () => {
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

  it("supports admin vehicle CRUD + deactivate and blocks driver writes with 403 FORBIDDEN", async () => {
    const adminPass = await hashPassword("admin-pass-123");
    const driverPass = await hashPassword("driver-pass-123");
    await createUser(db.prisma, {
      loginId: "veh-admin",
      role: "ADMIN",
      passwordHash: adminPass,
      mustChangePassword: false,
    });
    await createUser(db.prisma, {
      loginId: "veh-driver",
      role: "DRIVER",
      passwordHash: driverPass,
      mustChangePassword: false,
    });

    const adminToken = await loginAs(db, "veh-admin", "admin-pass-123");
    const driverToken = await loginAs(db, "veh-driver", "driver-pass-123");

    const createHandler = createCreateVehicleHandler(db.prisma);
    const listHandler = createListVehiclesHandler(db.prisma);
    const availableHandler = createAvailableVehiclesHandler(db.prisma);
    const getHandler = createGetVehicleHandler(db.prisma);
    const patchHandler = createUpdateVehicleHandler(db.prisma);
    const deactivateHandler = createDeactivateVehicleHandler(db.prisma);

    // Driver cannot create
    const driverCreateRes = await createHandler(
      new NextRequest("http://localhost:3000/api/v1/vehicles", {
        method: "POST",
        headers: {
          authorization: `Bearer ${driverToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          registrationNo: "KL01AB1234",
          name: "Test",
          brand: "Tata",
          model: "Ace",
          type: "LCV",
          fuelType: "DIESEL",
          initialOdometer: 100,
        }),
      }),
    );
    expect(driverCreateRes.status).toBe(403);

    // Admin creates vehicle with spaces/lowercase registrationNo -> normalized
    const createRes = await createHandler(
      new NextRequest("http://localhost:3000/api/v1/vehicles", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          registrationNo: "kl 01 ab 1234",
          name: "Trivandrum Van",
          brand: "Tata",
          model: "Ace",
          type: "LCV",
          fuelType: "DIESEL",
          initialOdometer: 12000,
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      data: { id: string; registrationNo: string; currentOdometer: number };
    };
    expect(createdJson.data.registrationNo).toBe("KL01AB1234");
    expect(createdJson.data.currentOdometer).toBe(12000);

    // Duplicate registration returns 422 with details.field
    const dupRes = await createHandler(
      new NextRequest("http://localhost:3000/api/v1/vehicles", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          registrationNo: "KL01AB1234",
          name: "Dup Van",
          brand: "Tata",
          model: "Ace",
          type: "LCV",
          fuelType: "DIESEL",
          initialOdometer: 0,
        }),
      }),
    );
    expect(dupRes.status).toBe(422);
    const dupJson = (await dupRes.json()) as {
      error: { code: string; details?: { field?: string } };
    };
    expect(dupJson.error.code).toBe("VALIDATION_FAILED");
    expect(dupJson.error.details?.field).toBe("registrationNo");

    // Driver can list available vehicles (inUse: false)
    const availRes = await availableHandler(
      new NextRequest("http://localhost:3000/api/v1/vehicles/available", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(availRes.status).toBe(200);
    const availJson = (await availRes.json()) as {
      data: Array<{ id: string; inUse: boolean }>;
    };
    expect(availJson.data.length).toBe(1);
    expect(availJson.data[0]?.inUse).toBe(false);

    // Admin lists, gets, patches, and deactivates
    const listRes = await listHandler(
      new NextRequest("http://localhost:3000/api/v1/vehicles?q=KL01&sortBy=name&sortDir=asc", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(listRes.status).toBe(200);

    const vehicleId = createdJson.data.id;
    const patchRes = await patchHandler(
      new NextRequest(`http://localhost:3000/api/v1/vehicles/${vehicleId}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Trivandrum Van 2" }),
      }),
      { params: Promise.resolve({ id: vehicleId }) },
    );
    expect(patchRes.status).toBe(200);

    const getRes = await getHandler(
      new NextRequest(`http://localhost:3000/api/v1/vehicles/${vehicleId}`, {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
      { params: Promise.resolve({ id: vehicleId }) },
    );
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as {
      data: { name: string; history: Array<{ action: string }> };
    };
    expect(getJson.data.name).toBe("Trivandrum Van 2");
    expect(getJson.data.history.length).toBe(2);

    const deactRes = await deactivateHandler(
      new NextRequest(`http://localhost:3000/api/v1/vehicles/${vehicleId}/deactivate`, {
        method: "POST",
        headers: { authorization: `Bearer ${adminToken}` },
      }),
      { params: Promise.resolve({ id: vehicleId }) },
    );
    expect(deactRes.status).toBe(200);
  }, 15_000);
});
