import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import {
  createCreateExpenseHandler,
  createListExpensesHandler,
  createUpdateExpenseHandler,
  createVoidExpenseHandler,
} from "@/lib/api/expense-handlers";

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

describe("/api/v1/expenses endpoints (bearer-only)", () => {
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

  it("EX-1 / EX-2 / EX-3: driver creates FUEL idempotently, REPAIRS is FORBIDDEN, admin lists/updates/voids", async () => {
    const passHash = await hashPassword("pass-123456");
    await createUser(db.prisma, {
      loginId: "admin_exp",
      passwordHash: passHash,
      role: "ADMIN",
    });
    await createUser(db.prisma, {
      loginId: "driver_exp",
      passwordHash: passHash,
      role: "DRIVER",
    });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const adminToken = await loginBearer(db, "admin_exp", "pass-123456");
    const driverToken = await loginBearer(db, "driver_exp", "pass-123456");

    const listHandler = createListExpensesHandler(db.prisma);
    const createHandler = createCreateExpenseHandler(db.prisma);
    const updateHandler = createUpdateExpenseHandler(db.prisma);
    const voidHandler = createVoidExpenseHandler(db.prisma);

    // Driver cannot list all expenses
    const driverListRes = await listHandler(
      new NextRequest("http://localhost:3000/api/v1/expenses", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverListRes.status).toBe(403);

    // Driver cannot add REPAIRS
    const repairsRes = await createHandler(
      new NextRequest("http://localhost:3000/api/v1/expenses", {
        method: "POST",
        headers: {
          authorization: `Bearer ${driverToken}`,
          "idempotency-key": randomUUID(),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          category: "REPAIRS",
          amount: "500.00",
          expenseDate: "2026-02-05",
        }),
      }),
    );
    expect(repairsRes.status).toBe(403);
    const repairsJson = (await repairsRes.json()) as { error: { code: string } };
    expect(repairsJson.error.code).toBe("FORBIDDEN");

    // Driver creates FUEL with idempotency
    const idemKey = randomUUID();
    const createRes = await createHandler(
      new NextRequest("http://localhost:3000/api/v1/expenses", {
        method: "POST",
        headers: {
          authorization: `Bearer ${driverToken}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          category: "FUEL",
          amount: "0.10",
          expenseDate: "2026-02-05",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as { data: { id: string; amount: string } };
    expect(createdJson.data.amount).toBe("0.10");

    // Replay returns same expense
    const replayRes = await createHandler(
      new NextRequest("http://localhost:3000/api/v1/expenses", {
        method: "POST",
        headers: {
          authorization: `Bearer ${driverToken}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          category: "FUEL",
          amount: "0.10",
          expenseDate: "2026-02-05",
        }),
      }),
    );
    expect(replayRes.status).toBe(201);
    const replayJson = (await replayRes.json()) as { data: { id: string } };
    expect(replayJson.data.id).toBe(createdJson.data.id);

    // Admin adds 0.20 OTHER -> totals = 0.30
    await createHandler(
      new NextRequest("http://localhost:3000/api/v1/expenses", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "idempotency-key": randomUUID(),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          category: "OTHER",
          amount: "0.20",
          expenseDate: "2026-02-05",
        }),
      }),
    );

    const listRes = await listHandler(
      new NextRequest(`http://localhost:3000/api/v1/expenses?vehicleId=${vehicle.id}`, {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      data: Array<{ id: string }>;
      meta: { totals: { totalAmount: string; count: number } };
    };
    expect(listJson.data).toHaveLength(2);
    expect(listJson.meta.totals.totalAmount).toBe("0.30");

    // Admin updates first expense to 1.00 and voids it
    const updateRes = await updateHandler(
      new NextRequest(`http://localhost:3000/api/v1/expenses/${createdJson.data.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ amount: "1.00" }),
      }),
      { params: Promise.resolve({ id: createdJson.data.id }) },
    );
    expect(updateRes.status).toBe(200);

    const voidRes = await voidHandler(
      new NextRequest(`http://localhost:3000/api/v1/expenses/${createdJson.data.id}/void`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ reason: "Entered twice" }),
      }),
      { params: Promise.resolve({ id: createdJson.data.id }) },
    );
    expect(voidRes.status).toBe(200);

    const afterVoidRes = await listHandler(
      new NextRequest(`http://localhost:3000/api/v1/expenses?vehicleId=${vehicle.id}`, {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    const afterVoidJson = (await afterVoidRes.json()) as {
      meta: { totals: { totalAmount: string; count: number } };
    };
    expect(afterVoidJson.meta.totals.count).toBe(1);
    expect(afterVoidJson.meta.totals.totalAmount).toBe("0.20");
  }, 30_000);
});
