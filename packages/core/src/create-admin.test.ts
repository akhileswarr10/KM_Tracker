import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setupTestDb, type TestDbContext } from "@vkm/db/test";
import { verifyPassword } from "./auth";
import { bootstrapAdminUser } from "./create-admin";
import { reportUnhandledError } from "./logger";

describe("create-admin bootstrap & error monitoring hook", () => {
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

  it("bootstrapAdminUser creates an active ADMIN with argon2id hash and USER_CREATED audit row", async () => {
    const created = await bootstrapAdminUser(db.prisma, {
      loginId: "first_admin",
      name: "First Admin",
      password: "StrongAdminPassword123",
    });

    expect(created.loginId).toBe("first_admin");
    expect(created.role).toBe("ADMIN");

    const row = await db.prisma.user.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.mustChangePassword).toBe(false);
    expect(await verifyPassword(row.passwordHash, "StrongAdminPassword123")).toBe(true);

    const auditRow = await db.prisma.auditLog.findFirst({
      where: { entityId: created.id, action: "USER_CREATED" },
    });
    expect(auditRow).not.toBeNull();

    await expect(
      bootstrapAdminUser(db.prisma, {
        loginId: "first_admin",
        name: "Duplicate",
        password: "StrongAdminPassword123",
      }),
    ).rejects.toThrow(/already exists/);
  });

  it("reportUnhandledError posts to ERROR_MONITOR_WEBHOOK_URL when configured and is a no-op otherwise", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    try {
      delete process.env["ERROR_MONITOR_WEBHOOK_URL"];
      await reportUnhandledError(new Error("boom"), {
        requestId: "req-1",
        path: "/api/v1/trips",
      });
      expect(fetchSpy).not.toHaveBeenCalled();

      process.env["ERROR_MONITOR_WEBHOOK_URL"] = "https://hooks.example.com/errors";
      await reportUnhandledError(new Error("boom"), {
        requestId: "req-2",
        path: "/api/v1/trips",
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      delete process.env["ERROR_MONITOR_WEBHOOK_URL"];
      fetchSpy.mockRestore();
    }
  });
});
