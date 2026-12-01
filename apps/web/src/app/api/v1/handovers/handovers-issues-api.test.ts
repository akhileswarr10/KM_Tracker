import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import {
  createCreateHandoverHandler,
  createListHandoversHandler,
  createListIssuesHandler,
  createReportIssueHandler,
  createUpdateIssueStatusHandler,
} from "@/lib/api/handover-issue-handlers";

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

describe("/api/v1/handovers & /api/v1/issues (bearer-only)", () => {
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

  it("HO-1 / HO-2: driver reports issue, other driver cannot see it, admin updates status and logs handover", async () => {
    const passHash = await hashPassword("pass-123456");
    await createUser(db.prisma, {
      loginId: "admin_hi",
      passwordHash: passHash,
      role: "ADMIN",
    });
    const driverA = await createUser(db.prisma, {
      loginId: "driver_hi_a",
      passwordHash: passHash,
      role: "DRIVER",
    });
    await createUser(db.prisma, {
      loginId: "driver_hi_b",
      passwordHash: passHash,
      role: "DRIVER",
    });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const adminToken = await loginBearer(db, "admin_hi", "pass-123456");
    const driverAToken = await loginBearer(db, "driver_hi_a", "pass-123456");
    const driverBToken = await loginBearer(db, "driver_hi_b", "pass-123456");

    const reportIssue = createReportIssueHandler(db.prisma);
    const listIssues = createListIssuesHandler(db.prisma);
    const patchIssue = createUpdateIssueStatusHandler(db.prisma);
    const createHo = createCreateHandoverHandler(db.prisma);
    const listHo = createListHandoversHandler(db.prisma);

    // Driver A reports issue
    const issRes = await reportIssue(
      new NextRequest("http://localhost:3000/api/v1/issues", {
        method: "POST",
        headers: {
          authorization: `Bearer ${driverAToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          title: "Brake noise",
          description: "Squeaking on light braking",
        }),
      }),
    );
    expect(issRes.status).toBe(201);
    const issJson = (await issRes.json()) as { data: { id: string } };

    // Driver B sees 0 issues
    const driverBList = await listIssues(
      new NextRequest("http://localhost:3000/api/v1/issues", {
        headers: { authorization: `Bearer ${driverBToken}` },
      }),
    );
    expect(((await driverBList.json()) as { data: unknown[] }).data).toHaveLength(0);

    // Driver cannot update status
    const driverPatch = await patchIssue(
      new NextRequest(`http://localhost:3000/api/v1/issues/${issJson.data.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${driverAToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "RESOLVED" }),
      }),
      { params: Promise.resolve({ id: issJson.data.id }) },
    );
    expect(driverPatch.status).toBe(403);

    // Admin updates status
    const adminPatch = await patchIssue(
      new NextRequest(`http://localhost:3000/api/v1/issues/${issJson.data.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "RESOLVED" }),
      }),
      { params: Promise.resolve({ id: issJson.data.id }) },
    );
    expect(adminPatch.status).toBe(200);

    // Admin logs manual handover
    const hoRes = await createHo(
      new NextRequest("http://localhost:3000/api/v1/handovers", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          toDriverId: driverA.id,
          odometerKm: 1050,
          condition: "NEEDS_ATTENTION",
        }),
      }),
    );
    expect(hoRes.status).toBe(201);

    const hoList = await listHo(
      new NextRequest(`http://localhost:3000/api/v1/handovers?vehicleId=${vehicle.id}`, {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(hoList.status).toBe(200);
    expect(((await hoList.json()) as { data: unknown[] }).data).toHaveLength(1);
  }, 30_000);
});
