import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler, createMeHandler } from "@/lib/api/auth-handlers";
import {
  createCreateUserHandler,
  createDeactivateUserHandler,
  createListUsersHandler,
  createResetUserPasswordHandler,
  createUpdateUserHandler,
} from "@/lib/api/user-handlers";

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

describe("/api/v1/users endpoints (real Postgres + bearer auth)", () => {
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

  it("supports admin user create/list/patch/reset-password/deactivate and revokes deactivated driver sessions", async () => {
    const adminPass = await hashPassword("admin-pass-123");
    await createUser(db.prisma, {
      loginId: "usr-admin",
      role: "ADMIN",
      passwordHash: adminPass,
      mustChangePassword: false,
    });

    const adminToken = await loginBearer(db, "usr-admin", "admin-pass-123");
    const createHandler = createCreateUserHandler(db.prisma);
    const listHandler = createListUsersHandler(db.prisma);
    const patchHandler = createUpdateUserHandler(db.prisma);
    const resetHandler = createResetUserPasswordHandler(db.prisma);
    const deactivateHandler = createDeactivateUserHandler(db.prisma);
    const meHandler = createMeHandler(db.prisma);

    // Create driver
    const createRes = await createHandler(
      new NextRequest("http://localhost:3000/api/v1/users", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          loginId: "driver-api-1",
          name: "Manoj Kumar",
          role: "DRIVER",
          phone: "+91-98470-12345",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      data: { user: { id: string; loginId: string }; temporaryPassword: string };
    };
    const driverId = createJson.data.user.id;
    const tempPass = createJson.data.temporaryPassword;
    expect(tempPass).toBeTruthy();

    // Driver logs in with temp password
    const driverToken = await loginBearer(db, "driver-api-1", tempPass);
    const driverMe = await meHandler(
      new NextRequest("http://localhost:3000/api/v1/me", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverMe.status).toBe(200);

    // List users never includes temporaryPassword or passwordHash
    const listRes = await listHandler(
      new NextRequest("http://localhost:3000/api/v1/users?role=DRIVER", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(listRes.status).toBe(200);
    const listText = await listRes.text();
    expect(listText).not.toContain(tempPass);
    expect(listText).not.toContain("passwordHash");

    // Update user
    const patchRes = await patchHandler(
      new NextRequest(`http://localhost:3000/api/v1/users/${driverId}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Manoj K." }),
      }),
      { params: Promise.resolve({ id: driverId }) },
    );
    expect(patchRes.status).toBe(200);

    // Reset password revokes existing driver session
    const resetRes = await resetHandler(
      new NextRequest(`http://localhost:3000/api/v1/users/${driverId}/reset-password`, {
        method: "POST",
        headers: { authorization: `Bearer ${adminToken}` },
      }),
      { params: Promise.resolve({ id: driverId }) },
    );
    expect(resetRes.status).toBe(200);
    const resetJson = (await resetRes.json()) as {
      data: { temporaryPassword: string };
    };
    expect(resetJson.data.temporaryPassword).not.toBe(tempPass);

    const driverMeAfterReset = await meHandler(
      new NextRequest("http://localhost:3000/api/v1/me", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverMeAfterReset.status).toBe(401);

    // Log in with new temp password, then deactivate
    const driverToken2 = await loginBearer(db, "driver-api-1", resetJson.data.temporaryPassword);
    const deactRes = await deactivateHandler(
      new NextRequest(`http://localhost:3000/api/v1/users/${driverId}/deactivate`, {
        method: "POST",
        headers: { authorization: `Bearer ${adminToken}` },
      }),
      { params: Promise.resolve({ id: driverId }) },
    );
    expect(deactRes.status).toBe(200);

    const driverMeAfterDeact = await meHandler(
      new NextRequest("http://localhost:3000/api/v1/me", {
        headers: { authorization: `Bearer ${driverToken2}` },
      }),
    );
    expect(driverMeAfterDeact.status).toBe(401);
  }, 15_000);
});
