import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { DriverDashboardDto } from "@vkm/validators";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import { createGetDriverDashboardHandler } from "@/lib/api/dashboard-handlers";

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

describe("GET /api/v1/dashboard/driver", () => {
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

  it("requires driver role and returns DriverDashboardDto", async () => {
    const pwHash = await hashPassword("Pass@1234");
    await createUser(db.prisma, {
      loginId: "admin_ddash",
      role: "ADMIN",
      passwordHash: pwHash,
    });
    await createUser(db.prisma, {
      loginId: "driver_ddash",
      role: "DRIVER",
      name: "Driver One",
      passwordHash: pwHash,
    });

    const adminToken = await loginBearer(db, "admin_ddash", "Pass@1234");
    const driverToken = await loginBearer(db, "driver_ddash", "Pass@1234");
    const handler = createGetDriverDashboardHandler(db.prisma, TEST_SECRET);

    const unauthRes = await handler(
      new NextRequest("http://localhost:3000/api/v1/dashboard/driver"),
    );
    expect(unauthRes.status).toBe(401);

    const adminRes = await handler(
      new NextRequest("http://localhost:3000/api/v1/dashboard/driver", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(adminRes.status).toBe(403);

    const driverRes = await handler(
      new NextRequest("http://localhost:3000/api/v1/dashboard/driver", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverRes.status).toBe(200);
    const json = (await driverRes.json()) as { data: DriverDashboardDto };
    expect(json.data.driverName).toBe("Driver One");
    expect(json.data.activeTrip).toBeNull();
    expect(json.data.recentTrips).toEqual([]);
    expect(json.data.recentFuel).toEqual([]);
  });
});
