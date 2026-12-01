import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { NotificationsListDto } from "@vkm/validators";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import {
  createCronAlertsHandler,
  createListNotificationsHandler,
  createMarkNotificationReadHandler,
} from "@/lib/api/alert-handlers";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";
const TEST_CRON_SECRET = "test-cron-secret-must-be-at-least-16-chars";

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

describe("GET /api/v1/internal/cron/alerts & /api/v1/notifications", () => {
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

  it("cron rejects missing/wrong secret and normal user sessions; notifications endpoints work", async () => {
    const pwHash = await hashPassword("Pass@1234");
    await createUser(db.prisma, {
      loginId: "admin_cron",
      role: "ADMIN",
      passwordHash: pwHash,
    });
    const vehicle = await createVehicle(db.prisma, {
      registrationNo: "KL07DD4004",
      initialOdometer: 1000,
      currentOdometer: 1000,
    });
    await db.prisma.vehicle.update({
      where: { id: vehicle.id },
      data: { pucExpiry: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000) },
    });

    const adminToken = await loginBearer(db, "admin_cron", "Pass@1234");
    const cronHandler = createCronAlertsHandler(db.prisma, TEST_CRON_SECRET);

    // 1. Missing Authorization header -> 401
    const missingRes = await cronHandler(
      new NextRequest("http://localhost:3000/api/v1/internal/cron/alerts"),
    );
    expect(missingRes.status).toBe(401);

    // 2. Wrong secret -> 401
    const wrongRes = await cronHandler(
      new NextRequest("http://localhost:3000/api/v1/internal/cron/alerts", {
        headers: { authorization: "Bearer wrong-secret-value" },
      }),
    );
    expect(wrongRes.status).toBe(401);

    // 3. Normal user session token -> 401
    const userSessionRes = await cronHandler(
      new NextRequest("http://localhost:3000/api/v1/internal/cron/alerts", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(userSessionRes.status).toBe(401);

    // 4. Valid CRON_SECRET -> 200
    const okRes = await cronHandler(
      new NextRequest("http://localhost:3000/api/v1/internal/cron/alerts", {
        headers: { authorization: `Bearer ${TEST_CRON_SECRET}` },
      }),
    );
    expect(okRes.status).toBe(200);
    const cronJson = (await okRes.json()) as {
      data: { createdCount: number; resolvedCount: number };
    };
    expect(cronJson.data.createdCount).toBe(1);

    // 5. Admin lists notifications and marks read
    const listHandler = createListNotificationsHandler(db.prisma, TEST_SECRET);
    const readHandler = createMarkNotificationReadHandler(db.prisma, TEST_SECRET);

    const listRes = await listHandler(
      new NextRequest("http://localhost:3000/api/v1/notifications", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { data: NotificationsListDto };
    expect(listJson.data.unreadCount).toBe(1);

    const notifId = listJson.data.items[0]!.id;
    const readRes = await readHandler(
      new NextRequest(`http://localhost:3000/api/v1/notifications/${notifId}/read`, {
        method: "POST",
        headers: { authorization: `Bearer ${adminToken}` },
      }),
      { params: Promise.resolve({ id: notifId }) },
    );
    expect(readRes.status).toBe(200);

    const listAfterRes = await listHandler(
      new NextRequest("http://localhost:3000/api/v1/notifications", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    const listAfterJson = (await listAfterRes.json()) as { data: NotificationsListDto };
    expect(listAfterJson.data.unreadCount).toBe(0);
  });
});
