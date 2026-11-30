import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { AppError } from "../errors";
import { createLogger } from "../logger";
import {
  changePassword,
  hashPassword,
  hashSessionToken,
  login,
  logout,
  requireAdmin,
  requireAuth,
  requireDriver,
  requireRole,
  resolveSession,
  SESSION_LIFETIME_MS,
  verifyPassword,
} from "./index";

const TEST_RATE_LIMIT_SECRET = "test-session-secret-must-be-at-least-32-chars";

function createMemoryLogSink(): { logs: string[]; stream: Writable } {
  const logs: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      logs.push(chunk.toString("utf8"));
      callback();
    },
  });
  return { logs, stream };
}

function flipOneChar(token: string): string {
  const last = token.slice(-1);
  const replacement = last === "A" ? "B" : "A";
  return token.slice(0, -1) + replacement;
}

describe("Auth service (real Postgres + argon2id)", () => {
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

  it("hashes passwords with argon2id and verifies matching/non-matching passwords", async () => {
    const hashed = await hashPassword("correct-horse-battery-staple");
    expect(hashed.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(hashed, "correct-horse-battery-staple")).toBe(true);
    expect(await verifyPassword(hashed, "wrong-password")).toBe(false);
    expect(await verifyPassword("not-a-hash", "anything")).toBe(false);
  });

  it("creates 32-byte base64url token, stores only sha-256, sets WEB/MOBILE lifetimes, and slides on resolveSession", async () => {
    const passwordHash = await hashPassword("driver-pass-123");
    const driver = await createUser(db.prisma, {
      loginId: "driver-session",
      role: "DRIVER",
      passwordHash,
      mustChangePassword: false,
    });

    const t0 = new Date("2026-11-30T10:00:00.000Z");
    const webLogin = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET },
      { requestId: randomUUID(), ip: "10.0.0.1", now: t0 },
      { loginId: "driver-session", password: "driver-pass-123", client: "WEB" },
    );

    expect(Buffer.from(webLogin.token, "base64url").length).toBe(32);
    expect(webLogin.expiresAt.getTime()).toBe(t0.getTime() + SESSION_LIFETIME_MS.WEB);

    const storedSession = await db.prisma.session.findFirst({
      where: { userId: driver.id },
    });
    expect(storedSession).not.toBeNull();
    expect(storedSession?.tokenHash).toBe(hashSessionToken(webLogin.token));
    expect(storedSession?.tokenHash).not.toBe(webLogin.token);

    // Wrong by one character returns null
    const wrongToken = flipOneChar(webLogin.token);
    expect(await resolveSession(db.prisma, wrongToken, t0)).toBeNull();

    // Sliding expiration on resolveSession
    const t1 = new Date("2026-12-01T10:00:00.000Z");
    const resolved = await resolveSession(db.prisma, webLogin.token, t1);
    expect(resolved).not.toBeNull();
    expect(resolved?.user.id).toBe(driver.id);
    expect(resolved?.user.role).toBe("DRIVER");
    expect(resolved?.session.lastUsedAt.getTime()).toBe(t1.getTime());
    expect(resolved?.session.expiresAt.getTime()).toBe(t1.getTime() + SESSION_LIFETIME_MS.WEB);

    // Mobile lifetime is 30 days
    const mobileLogin = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET },
      { requestId: randomUUID(), now: t0 },
      { loginId: "driver-session", password: "driver-pass-123", client: "MOBILE" },
    );
    expect(mobileLogin.expiresAt.getTime()).toBe(t0.getTime() + SESSION_LIFETIME_MS.MOBILE);
  }, 15_000);

  it("rejects expired sessions, revoked sessions (logout), and deactivated users", async () => {
    const passwordHash = await hashPassword("secret-123");
    const user = await createUser(db.prisma, {
      loginId: "driver-exp",
      role: "DRIVER",
      passwordHash,
      mustChangePassword: false,
    });

    const t0 = new Date("2026-11-30T10:00:00.000Z");
    const result = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET },
      { requestId: randomUUID(), now: t0 },
      { loginId: "driver-exp", password: "secret-123", client: "WEB" },
    );

    // Expired session returns null
    const afterExpiry = new Date(t0.getTime() + SESSION_LIFETIME_MS.WEB + 1000);
    expect(await resolveSession(db.prisma, result.token, afterExpiry)).toBeNull();

    // Logout revokes session
    const active = await resolveSession(db.prisma, result.token, t0);
    expect(active).not.toBeNull();
    await logout(db.prisma, active!.session.id, t0);
    expect(await resolveSession(db.prisma, result.token, t0)).toBeNull();

    // Deactivated user cannot use a live session or log in
    const secondLogin = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET },
      { requestId: randomUUID(), now: t0 },
      { loginId: "driver-exp", password: "secret-123", client: "WEB" },
    );
    await db.prisma.user.update({
      where: { id: user.id },
      data: { isActive: false },
    });
    expect(await resolveSession(db.prisma, secondLogin.token, t0)).toBeNull();
    await expect(
      login(
        { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET },
        { requestId: randomUUID(), now: t0 },
        { loginId: "driver-exp", password: "secret-123", client: "WEB" },
      ),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  }, 15_000);

  it("enforces mustChangePassword and revokes other sessions on changePassword", async () => {
    const passwordHash = await hashPassword("temp-password");
    const user = await createUser(db.prisma, {
      loginId: "new-driver",
      role: "DRIVER",
      passwordHash,
      mustChangePassword: true,
    });

    const t0 = new Date("2026-11-30T10:00:00.000Z");
    const sessionA = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET },
      { requestId: randomUUID(), now: t0 },
      { loginId: "new-driver", password: "temp-password", client: "WEB" },
    );
    const sessionB = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET },
      { requestId: randomUUID(), now: t0 },
      { loginId: "new-driver", password: "temp-password", client: "MOBILE" },
    );

    const resolvedA = await resolveSession(db.prisma, sessionA.token, t0);
    expect(resolvedA?.user.mustChangePassword).toBe(true);

    // Blocked on normal routes
    expect(() => requireAuth(resolvedA?.user)).toThrowError(AppError);
    try {
      requireAuth(resolvedA?.user);
    } catch (err) {
      expect((err as AppError).code).toBe("MUST_CHANGE_PASSWORD");
    }
    // Allowed for change-password and logout
    expect(requireAuth(resolvedA?.user, { allowMustChangePassword: true }).id).toBe(user.id);

    // Change password on sessionA -> revokes sessionB, keeps sessionA
    await changePassword(
      db.prisma,
      { userId: user.id, sessionId: resolvedA!.session.id, requestId: randomUUID(), now: t0 },
      { currentPassword: "temp-password", newPassword: "new-strong-password" },
    );

    const resolvedAAfter = await resolveSession(db.prisma, sessionA.token, t0);
    expect(resolvedAAfter?.user.mustChangePassword).toBe(false);
    expect(await resolveSession(db.prisma, sessionB.token, t0)).toBeNull();
  }, 15_000);

  it("AU-1 audits failed logins and enforces in-DB rate limit lockout and recovery per loginId and IP", async () => {
    const passwordHash = await hashPassword("real-password");
    await createUser(db.prisma, {
      loginId: "ratelimit-user",
      role: "DRIVER",
      passwordHash,
      mustChangePassword: false,
    });

    const rateLimitConfig = {
      maxAttempts: 3,
      windowMs: 60_000,
      lockoutMs: 120_000,
    };
    const t0 = new Date("2026-11-30T10:00:00.000Z");

    for (let i = 0; i < 3; i++) {
      await expect(
        login(
          { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET, rateLimitConfig },
          { requestId: randomUUID(), ip: "203.0.113.9", now: t0 },
          { loginId: "ratelimit-user", password: "wrong", client: "WEB" },
        ),
      ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    }

    // 4th attempt is blocked by rate limit even with correct password
    await expect(
      login(
        { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET, rateLimitConfig },
        { requestId: randomUUID(), ip: "203.0.113.9", now: new Date(t0.getTime() + 1000) },
        { loginId: "ratelimit-user", password: "real-password", client: "WEB" },
      ),
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });

    // Different loginId from the same blocked IP is also rate-limited
    await expect(
      login(
        { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET, rateLimitConfig },
        { requestId: randomUUID(), ip: "203.0.113.9", now: new Date(t0.getTime() + 1000) },
        { loginId: "other-user", password: "any", client: "WEB" },
      ),
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });

    // AU-1: failed logins and rate-limited login were audited
    const auditRows = await db.prisma.auditLog.findMany({
      where: { action: "LOGIN_FAILED" },
    });
    expect(auditRows.length).toBe(5);
    expect(auditRows.some((r) => r.reason === "RATE_LIMITED")).toBe(true);

    // Recovery after lockoutMs expires
    const afterLockout = new Date(t0.getTime() + rateLimitConfig.lockoutMs + 1000);
    const recovered = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET, rateLimitConfig },
      { requestId: randomUUID(), ip: "203.0.113.9", now: afterLockout },
      { loginId: "ratelimit-user", password: "real-password", client: "WEB" },
    );
    expect(recovered.user.loginId).toBe("ratelimit-user");
  }, 15_000);

  it("enforces requireRole, requireAdmin, and requireDriver helpers", () => {
    const admin = {
      id: "u1",
      loginId: "admin",
      name: "Admin",
      role: "ADMIN" as const,
      isActive: true,
      mustChangePassword: false,
    };
    const driver = {
      id: "u2",
      loginId: "driver1",
      name: "Driver",
      role: "DRIVER" as const,
      isActive: true,
      mustChangePassword: false,
    };

    expect(requireAdmin({ user: admin }).id).toBe("u1");
    expect(requireDriver({ user: driver }).id).toBe("u2");
    expect(requireRole({ user: driver }, ["ADMIN", "DRIVER"]).id).toBe("u2");

    expect(() => requireAdmin({ user: driver })).toThrowError(AppError);
    try {
      requireAdmin({ user: driver });
    } catch (err) {
      expect((err as AppError).code).toBe("FORBIDDEN");
    }

    try {
      requireRole({ user: null }, ["ADMIN"]);
    } catch (err) {
      expect((err as AppError).code).toBe("UNAUTHENTICATED");
    }
  });

  it("never logs raw passwords or session tokens", async () => {
    const secretPassword = "ultra-secret-password-999";
    const passwordHash = await hashPassword(secretPassword);
    await createUser(db.prisma, {
      loginId: "log-check-user",
      role: "DRIVER",
      passwordHash,
      mustChangePassword: false,
    });

    const { logs, stream } = createMemoryLogSink();
    const logger = createLogger({ requestId: "req-log-check", destination: stream });

    const res = await login(
      { prisma: db.prisma, rateLimitSecret: TEST_RATE_LIMIT_SECRET, logger },
      { requestId: "req-log-check" },
      { loginId: "log-check-user", password: secretPassword, client: "MOBILE" },
    );

    const combined = logs.join("\n");
    expect(combined).not.toContain(secretPassword);
    expect(combined).not.toContain(res.token);
  }, 15_000);
});
