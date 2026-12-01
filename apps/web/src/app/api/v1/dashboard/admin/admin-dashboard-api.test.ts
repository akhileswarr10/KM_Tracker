import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { AdminDashboardDto } from "@vkm/validators";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import { createGetAdminDashboardHandler } from "@/lib/api/dashboard-handlers";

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

describe("GET /api/v1/dashboard/admin", () => {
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

  it("requires admin role and returns AdminDashboardDto", async () => {
    const pwHash = await hashPassword("Pass@1234");
    await createUser(db.prisma, {
      loginId: "admin_dash",
      role: "ADMIN",
      passwordHash: pwHash,
    });
    await createUser(db.prisma, {
      loginId: "driver_dash",
      role: "DRIVER",
      passwordHash: pwHash,
    });

    const adminToken = await loginBearer(db, "admin_dash", "Pass@1234");
    const driverToken = await loginBearer(db, "driver_dash", "Pass@1234");
    const handler = createGetAdminDashboardHandler(db.prisma, TEST_SECRET);

    const unauthRes = await handler(
      new NextRequest("http://localhost:3000/api/v1/dashboard/admin"),
    );
    expect(unauthRes.status).toBe(401);

    const driverRes = await handler(
      new NextRequest("http://localhost:3000/api/v1/dashboard/admin", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverRes.status).toBe(403);

    const adminRes = await handler(
      new NextRequest("http://localhost:3000/api/v1/dashboard/admin", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(adminRes.status).toBe(200);
    const json = (await adminRes.json()) as { data: AdminDashboardDto };
    expect(json.data.activeVehicleCount).toBe(0);
    expect(json.data.onRoadNow).toEqual([]);
    expect(json.data.monthlyKmSeries).toHaveLength(6);
  });
});
