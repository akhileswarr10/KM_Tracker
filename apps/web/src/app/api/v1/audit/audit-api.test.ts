import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { AuditLogEntryDto } from "@vkm/validators";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import { createListAuditLogsHandler } from "@/lib/api/audit-handlers";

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

describe("GET /api/v1/audit", () => {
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

  it("requires admin role and filters/paginates audit logs", async () => {
    const pwHash = await hashPassword("Pass@1234");
    const admin = await createUser(db.prisma, {
      loginId: "admin_audit",
      role: "ADMIN",
      passwordHash: pwHash,
    });
    await createUser(db.prisma, {
      loginId: "driver_audit",
      role: "DRIVER",
      passwordHash: pwHash,
    });

    await db.prisma.auditLog.create({
      data: {
        actorId: admin.id,
        action: "VEHICLE_CREATED",
        entityType: "Vehicle",
        entityId: "veh-1",
        after: { registrationNo: "KL07AA1234" },
        requestId: "req-1",
      },
    });

    const adminToken = await loginBearer(db, "admin_audit", "Pass@1234");
    const driverToken = await loginBearer(db, "driver_audit", "Pass@1234");
    const handler = createListAuditLogsHandler(db.prisma, TEST_SECRET);

    const unauthRes = await handler(new NextRequest("http://localhost:3000/api/v1/audit"));
    expect(unauthRes.status).toBe(401);

    const driverRes = await handler(
      new NextRequest("http://localhost:3000/api/v1/audit", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverRes.status).toBe(403);

    const adminRes = await handler(
      new NextRequest(
        "http://localhost:3000/api/v1/audit?entityType=Vehicle&action=VEHICLE_CREATED&page=1&pageSize=10",
        {
          headers: { authorization: `Bearer ${adminToken}` },
        },
      ),
    );
    expect(adminRes.status).toBe(200);
    const json = (await adminRes.json()) as {
      data: AuditLogEntryDto[];
      meta: { total: number; page: number; pageSize: number };
    };
    expect(json.meta.total).toBe(1);
    expect(json.data[0]!.action).toBe("VEHICLE_CREATED");
    expect(json.data[0]!.entityId).toBe("veh-1");
  });
});
