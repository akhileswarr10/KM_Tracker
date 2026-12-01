import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import {
  createDailyReportHandler,
  createDriverReportHandler,
  createExpenseReportHandler,
  createVehicleReportHandler,
} from "@/lib/api/report-handlers";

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

describe("/api/v1/reports endpoints (bearer-only)", () => {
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

  it("CL-10: admin reads vehicles, drivers, daily, and expenses reports; driver gets 403", async () => {
    const passHash = await hashPassword("pass-123456");
    await createUser(db.prisma, {
      loginId: "admin_rep",
      passwordHash: passHash,
      role: "ADMIN",
    });
    await createUser(db.prisma, {
      loginId: "driver_rep",
      passwordHash: passHash,
      role: "DRIVER",
    });
    await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const adminToken = await loginBearer(db, "admin_rep", "pass-123456");
    const driverToken = await loginBearer(db, "driver_rep", "pass-123456");

    const vHandler = createVehicleReportHandler(db.prisma);
    const dHandler = createDriverReportHandler(db.prisma);
    const pHandler = createDailyReportHandler(db.prisma);
    const eHandler = createExpenseReportHandler(db.prisma);

    const driverRes = await vHandler(
      new NextRequest("http://localhost:3000/api/v1/reports/vehicles", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverRes.status).toBe(403);

    const [vRes, dRes, pRes, eRes] = await Promise.all([
      vHandler(
        new NextRequest("http://localhost:3000/api/v1/reports/vehicles", {
          headers: { authorization: `Bearer ${adminToken}` },
        }),
      ),
      dHandler(
        new NextRequest("http://localhost:3000/api/v1/reports/drivers", {
          headers: { authorization: `Bearer ${adminToken}` },
        }),
      ),
      pHandler(
        new NextRequest("http://localhost:3000/api/v1/reports/daily?groupBy=week", {
          headers: { authorization: `Bearer ${adminToken}` },
        }),
      ),
      eHandler(
        new NextRequest("http://localhost:3000/api/v1/reports/expenses?groupBy=category", {
          headers: { authorization: `Bearer ${adminToken}` },
        }),
      ),
    ]);

    expect(vRes.status).toBe(200);
    expect(dRes.status).toBe(200);
    expect(pRes.status).toBe(200);
    expect(eRes.status).toBe(200);
  }, 30_000);
});
