import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTrip, createUser, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { login, resolveSession, type ServiceContext } from "../auth";
import {
  createUserAccount,
  deactivateUserAccount,
  listUsers,
  resetUserPassword,
  updateUserAccount,
} from "./index";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

describe("User service (real Postgres)", () => {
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

  function makeCtx(user: {
    id: string;
    loginId: string;
    name: string;
    role: "ADMIN" | "DRIVER";
  }): ServiceContext {
    return {
      user: {
        ...user,
        isActive: true,
        mustChangePassword: false,
      },
      sessionId: randomUUID(),
      requestId: randomUUID(),
    };
  }

  it("creates driver/admin with one-time temporary password (never retrievable again) and audits USER_CREATED", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const adminCtx = makeCtx(admin);

    const created = await createUserAccount(db.prisma, adminCtx, {
      loginId: "DriverOne",
      name: "Suresh Babu",
      role: "DRIVER",
      phone: "+91-98470-00002",
    });

    expect(created.user.loginId).toBe("driverone");
    expect(created.user.mustChangePassword).toBe(true);
    expect(created.temporaryPassword.length).toBe(12);

    // Driver can log in with the temporary password
    const loginRes = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_SECRET },
      { requestId: randomUUID() },
      { loginId: "driverone", password: created.temporaryPassword, client: "MOBILE" },
    );
    expect(loginRes.user.mustChangePassword).toBe(true);

    // Temporary password is never stored or retrievable via listUsers or AuditLog
    const listed = await listUsers(db.prisma, adminCtx, { q: "driverone" });
    expect(listed.items.length).toBe(1);
    const listedJson = JSON.stringify(listed.items[0]);
    expect(listedJson).not.toContain(created.temporaryPassword);
    expect(listedJson).not.toContain("passwordHash");

    const auditRow = await db.prisma.auditLog.findFirst({
      where: { action: "USER_CREATED", entityId: created.user.id },
    });
    expect(auditRow).not.toBeNull();
    expect(JSON.stringify(auditRow)).not.toContain(created.temporaryPassword);
  }, 15_000);

  it("enforces ADMIN role checks on all user management operations", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const driverCtx = makeCtx(driver);

    await expect(
      createUserAccount(db.prisma, driverCtx, {
        loginId: "x1",
        name: "X",
        role: "DRIVER",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(listUsers(db.prisma, driverCtx)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      updateUserAccount(db.prisma, driverCtx, driver.id, { name: "New" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(resetUserPassword(db.prisma, driverCtx, driver.id)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(deactivateUserAccount(db.prisma, driverCtx, driver.id)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  }, 15_000);

  it("updates user, resets password (revoking sessions), and audits each action", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const adminCtx = makeCtx(admin);

    const { user, temporaryPassword } = await createUserAccount(db.prisma, adminCtx, {
      loginId: "driver-reset",
      name: "Anil Thomas",
      role: "DRIVER",
    });

    const updated = await updateUserAccount(db.prisma, adminCtx, user.id, {
      name: "Anil T.",
      phone: "+91-98470-99999",
    });
    expect(updated.name).toBe("Anil T.");
    expect(updated.phone).toBe("+91-98470-99999");

    const session = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_SECRET },
      { requestId: randomUUID() },
      { loginId: "driver-reset", password: temporaryPassword, client: "WEB" },
    );
    expect(await resolveSession(db.prisma, session.token)).not.toBeNull();

    const reset = await resetUserPassword(db.prisma, adminCtx, user.id);
    expect(reset.temporaryPassword).not.toBe(temporaryPassword);
    expect(reset.user.mustChangePassword).toBe(true);
    // Old session revoked
    expect(await resolveSession(db.prisma, session.token)).toBeNull();

    const auditActions = await db.prisma.auditLog.findMany({
      where: { entityId: user.id },
      orderBy: { createdAt: "asc" },
    });
    expect(auditActions.map((a) => a.action)).toEqual([
      "USER_CREATED",
      "USER_UPDATED",
      "PASSWORD_RESET",
    ]);
  }, 15_000);

  it("blocks deactivation while driver has an ACTIVE trip, then revokes sessions and blocks login once deactivated", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const adminCtx = makeCtx(admin);

    const { user, temporaryPassword } = await createUserAccount(db.prisma, adminCtx, {
      loginId: "driver-busy",
      name: "Vinod Menon",
      role: "DRIVER",
    });

    const session = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_SECRET },
      { requestId: randomUUID() },
      { loginId: "driver-busy", password: temporaryPassword, client: "MOBILE" },
    );

    const activeTrip = await createTrip(db.prisma, {
      driverId: user.id,
      status: "ACTIVE",
    });

    await expect(deactivateUserAccount(db.prisma, adminCtx, user.id)).rejects.toMatchObject({
      code: "DRIVER_HAS_ACTIVE_TRIP",
    });

    // Close trip, then deactivate succeeds
    await db.prisma.trip.update({
      where: { id: activeTrip.id },
      data: {
        status: "CLOSED",
        endKm: activeTrip.startKm + 25,
        distanceKm: 25,
        endedAt: new Date(),
      },
    });

    const deactivated = await deactivateUserAccount(db.prisma, adminCtx, user.id);
    expect(deactivated.isActive).toBe(false);

    // Existing session stopped working
    expect(await resolveSession(db.prisma, session.token)).toBeNull();

    // Deactivated driver cannot log in
    await expect(
      login(
        { prisma: db.prisma, rateLimitSecret: TEST_SECRET },
        { requestId: randomUUID() },
        { loginId: "driver-busy", password: temporaryPassword, client: "MOBILE" },
      ),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });

    const deactAudit = await db.prisma.auditLog.findFirst({
      where: { entityId: user.id, action: "USER_DEACTIVATED" },
    });
    expect(deactAudit).not.toBeNull();
  }, 15_000);
});
