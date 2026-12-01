import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import {
  createCreateMaintenanceHandler,
  createListMaintenanceHandler,
  createUpdateMaintenanceHandler,
} from "@/lib/api/maintenance-handlers";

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

describe("/api/v1/maintenance endpoints (bearer-only)", () => {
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

  it("MN-1 / MN-2: admin creates, lists, and updates maintenance; driver gets 403", async () => {
    const passHash = await hashPassword("pass-123456");
    await createUser(db.prisma, {
      loginId: "admin_mn",
      passwordHash: passHash,
      role: "ADMIN",
    });
    await createUser(db.prisma, {
      loginId: "driver_mn",
      passwordHash: passHash,
      role: "DRIVER",
    });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 10000,
      currentOdometer: 10000,
    });

    const adminToken = await loginBearer(db, "admin_mn", "pass-123456");
    const driverToken = await loginBearer(db, "driver_mn", "pass-123456");

    const listHandler = createListMaintenanceHandler(db.prisma);
    const createHandler = createCreateMaintenanceHandler(db.prisma);
    const updateHandler = createUpdateMaintenanceHandler(db.prisma);

    const driverRes = await listHandler(
      new NextRequest("http://localhost:3000/api/v1/maintenance", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverRes.status).toBe(403);

    const createRes = await createHandler(
      new NextRequest("http://localhost:3000/api/v1/maintenance", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          type: "10k service",
          serviceDate: "2026-02-10",
          odometerKm: 10200,
          cost: "2500.00",
          expenseCategory: "MAINTENANCE",
          nextServiceKm: 10600,
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      data: { id: string; dueSoon: boolean; cost: string };
    };
    expect(createdJson.data.cost).toBe("2500.00");
    expect(createdJson.data.dueSoon).toBe(true);

    const listRes = await listHandler(
      new NextRequest(`http://localhost:3000/api/v1/maintenance?vehicleId=${vehicle.id}`, {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(listRes.status).toBe(200);
    expect(((await listRes.json()) as { data: unknown[] }).data).toHaveLength(1);

    const patchRes = await updateHandler(
      new NextRequest(`http://localhost:3000/api/v1/maintenance/${createdJson.data.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ nextServiceKm: 20000 }),
      }),
      { params: Promise.resolve({ id: createdJson.data.id }) },
    );
    expect(patchRes.status).toBe(200);
    expect(((await patchRes.json()) as { data: { dueSoon: boolean } }).data.dueSoon).toBe(false);
  }, 30_000);
});
