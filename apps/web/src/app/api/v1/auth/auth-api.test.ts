import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { audit, hashPassword } from "@vkm/core";
import { createUser, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { withApi } from "@/lib/api/with-api";
import {
  createChangePasswordHandler,
  createLoginHandler,
  createLogoutHandler,
  createMeHandler,
} from "@/lib/api/auth-handlers";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

describe("Auth API routes, withApi(), CSRF, Idempotency-Key, and audit.record()", () => {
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

  it("allows a bearer-only client to log in, call /me, and log out with no cookies at all", async () => {
    const passwordHash = await hashPassword("mobile-pass-123");
    const user = await createUser(db.prisma, {
      loginId: "mobile-driver",
      role: "DRIVER",
      passwordHash,
      mustChangePassword: false,
    });

    const loginHandler = createLoginHandler(db.prisma, TEST_SECRET);
    const meHandler = createMeHandler(db.prisma);
    const logoutHandler = createLogoutHandler(db.prisma);

    // 1. Mobile login returns token in body and sets NO cookie
    const loginReq = new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        loginId: "mobile-driver",
        password: "mobile-pass-123",
        client: "mobile",
      }),
    });
    const loginRes = await loginHandler(loginReq);
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers.get("x-request-id")).toBeTruthy();
    expect(loginRes.headers.get("set-cookie")).toBeNull();

    const loginJson = (await loginRes.json()) as {
      data: { token: string; user: { id: string; role: string } };
    };
    expect(loginJson.data.token).toBeTruthy();
    expect(loginJson.data.user.id).toBe(user.id);

    // 2. Call /me with Authorization: Bearer <token> and no cookies
    const meReq = new NextRequest("http://localhost:3000/api/v1/me", {
      method: "GET",
      headers: { authorization: `Bearer ${loginJson.data.token}` },
    });
    const meRes = await meHandler(meReq);
    expect(meRes.status).toBe(200);
    expect(meRes.headers.get("x-request-id")).toBeTruthy();
    const meJson = (await meRes.json()) as {
      data: { user: { id: string; loginId: string }; role: string; mustChangePassword: boolean };
    };
    expect(meJson.data.user.loginId).toBe("mobile-driver");
    expect(meJson.data.role).toBe("DRIVER");
    expect(meJson.data.mustChangePassword).toBe(false);

    // 3. Logout with bearer token and NO Origin header (bearer exempt from CSRF)
    const logoutReq = new NextRequest("http://localhost:3000/api/v1/auth/logout", {
      method: "POST",
      headers: { authorization: `Bearer ${loginJson.data.token}` },
    });
    const logoutRes = await logoutHandler(logoutReq);
    expect(logoutRes.status).toBe(200);

    // 4. Revoked token fails /me with UNAUTHENTICATED
    const meAfterLogout = await meHandler(
      new NextRequest("http://localhost:3000/api/v1/me", {
        method: "GET",
        headers: { authorization: `Bearer ${loginJson.data.token}` },
      }),
    );
    expect(meAfterLogout.status).toBe(401);
    const errJson = (await meAfterLogout.json()) as { error: { code: string } };
    expect(errJson.error.code).toBe("UNAUTHENTICATED");
  }, 15_000);

  it("returns UNAUTHENTICATED envelope on unauthenticated calls to protected routes", async () => {
    const meHandler = createMeHandler(db.prisma);
    const logoutHandler = createLogoutHandler(db.prisma);
    const changePassHandler = createChangePasswordHandler(db.prisma);

    for (const [handler, path, method] of [
      [meHandler, "/api/v1/me", "GET"],
      [logoutHandler, "/api/v1/auth/logout", "POST"],
      [changePassHandler, "/api/v1/auth/change-password", "POST"],
    ] as const) {
      const req = new NextRequest(`http://localhost:3000${path}`, { method });
      const res = await handler(req);
      expect(res.status).toBe(401);
      expect(res.headers.get("x-request-id")).toBeTruthy();
      const json = (await res.json()) as { error: { code: string; message: string } };
      expect(json.error.code).toBe("UNAUTHENTICATED");
    }
  }, 15_000);

  it("sets httpOnly cookie on web login and enforces CSRF Origin check on cookie mutations", async () => {
    const passwordHash = await hashPassword("web-pass-123");
    await createUser(db.prisma, {
      loginId: "web-admin",
      role: "ADMIN",
      passwordHash,
      mustChangePassword: false,
    });

    const loginHandler = createLoginHandler(db.prisma, TEST_SECRET);
    const logoutHandler = createLogoutHandler(db.prisma);

    const loginRes = await loginHandler(
      new NextRequest("http://localhost:3000/api/v1/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          loginId: "web-admin",
          password: "web-pass-123",
          client: "web",
        }),
      }),
    );
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("vkm_session=");
    expect(setCookie.toLowerCase()).toContain("httponly");

    const loginJson = (await loginRes.json()) as { data: { token?: string } };
    expect(loginJson.data.token).toBeUndefined();

    const cookiePair = setCookie.split(";")[0]!;

    // Cookie mutation with mismatched Origin is rejected (403 FORBIDDEN)
    const badOriginRes = await logoutHandler(
      new NextRequest("http://localhost:3000/api/v1/auth/logout", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "https://evil.example",
          cookie: cookiePair,
        },
      }),
    );
    expect(badOriginRes.status).toBe(403);

    // Cookie mutation with matching Origin succeeds
    const goodOriginRes = await logoutHandler(
      new NextRequest("http://localhost:3000/api/v1/auth/logout", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: cookiePair,
        },
      }),
    );
    expect(goodOriginRes.status).toBe(200);
  }, 15_000);

  it("replays identical Idempotency-Key + body and rejects different body with IDEMPOTENCY_CONFLICT", async () => {
    const passwordHash = await hashPassword("idem-pass-123");
    await createUser(db.prisma, {
      loginId: "idem-driver",
      role: "DRIVER",
      passwordHash,
      mustChangePassword: false,
    });

    const loginHandler = createLoginHandler(db.prisma, TEST_SECRET);
    const loginRes = await loginHandler(
      new NextRequest("http://localhost:3000/api/v1/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          loginId: "idem-driver",
          password: "idem-pass-123",
          client: "mobile",
        }),
      }),
    );
    const { data } = (await loginRes.json()) as { data: { token: string } };

    let handlerExecutions = 0;
    const echoHandler = withApi(
      {
        auth: "required",
        idempotent: true,
        routeKey: "POST /api/v1/test-idem",
        bodySchema: z.object({ value: z.number() }),
        prisma: db.prisma,
      },
      async ({ body }) => {
        handlerExecutions += 1;
        return { data: { echoed: body.value, run: handlerExecutions }, status: 201 };
      },
    );

    const idemKey = randomUUID();
    const first = await echoHandler(
      new NextRequest("http://localhost:3000/api/v1/test-idem", {
        method: "POST",
        headers: {
          authorization: `Bearer ${data.token}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ value: 42 }),
      }),
    );
    expect(first.status).toBe(201);
    const firstJson = (await first.json()) as { data: { echoed: number; run: number } };
    expect(firstJson.data).toEqual({ echoed: 42, run: 1 });

    // Replay with same key & body -> handler NOT re-executed
    const second = await echoHandler(
      new NextRequest("http://localhost:3000/api/v1/test-idem", {
        method: "POST",
        headers: {
          authorization: `Bearer ${data.token}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ value: 42 }),
      }),
    );
    expect(second.status).toBe(201);
    const secondJson = (await second.json()) as { data: { echoed: number; run: number } };
    expect(secondJson.data).toEqual({ echoed: 42, run: 1 });
    expect(handlerExecutions).toBe(1);

    // Same key with DIFFERENT body -> 409 IDEMPOTENCY_CONFLICT
    const conflict = await echoHandler(
      new NextRequest("http://localhost:3000/api/v1/test-idem", {
        method: "POST",
        headers: {
          authorization: `Bearer ${data.token}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ value: 99 }),
      }),
    );
    expect(conflict.status).toBe(409);
    const conflictJson = (await conflict.json()) as { error: { code: string } };
    expect(conflictJson.error.code).toBe("IDEMPOTENCY_CONFLICT");
  }, 15_000);

  it("AU-2 / AU-4 audit.record() writes audit row inside the caller transaction", async () => {
    const user = await createUser(db.prisma, { loginId: "audit-user" });
    const reqId = randomUUID();

    await db.prisma.$transaction(async (tx) => {
      await audit.record(tx, {
        actorId: user.id,
        action: "USER_CREATED",
        entityType: "User",
        entityId: user.id,
        after: { loginId: user.loginId },
        requestId: reqId,
      });
    });

    const row = await db.prisma.auditLog.findFirst({ where: { requestId: reqId } });
    expect(row).not.toBeNull();
    expect(row?.action).toBe("USER_CREATED");
    expect(row?.actorId).toBe(user.id);
  }, 15_000);
});
