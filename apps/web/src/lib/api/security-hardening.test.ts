import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import { withApi } from "@/lib/api/with-api";
import { buildSecurityHeaders } from "@/lib/security-headers";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

describe("security hardening: headers, cookies, CSRF Origin, and write rate limits", () => {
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

  it("buildSecurityHeaders sets strict CSP (no unsafe-inline scripts, frame-ancestors none), nosniff, referrer, and HSTS in production", () => {
    const devHeaders = Object.fromEntries(
      buildSecurityHeaders(false).map((h) => [h.key, h.value]),
    );
    expect(devHeaders["Content-Security-Policy"]).toContain("script-src 'self'");
    expect(devHeaders["Content-Security-Policy"]).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(devHeaders["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(devHeaders["X-Content-Type-Options"]).toBe("nosniff");
    expect(devHeaders["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(devHeaders["X-Frame-Options"]).toBe("DENY");
    expect(devHeaders["Strict-Transport-Security"]).toBeUndefined();

    const prodHeaders = Object.fromEntries(
      buildSecurityHeaders(true).map((h) => [h.key, h.value]),
    );
    expect(prodHeaders["Strict-Transport-Security"]).toContain("max-age=31536000");
  });

  it("sets HttpOnly, SameSite=Lax, Path=/, and Secure (in prod) on web session cookie, and enforces CSRF Origin", async () => {
    const pwHash = await hashPassword("Pass@1234");
    await createUser(db.prisma, {
      loginId: "sec_driver",
      role: "DRIVER",
      passwordHash: pwHash,
    });

    vi.stubEnv("NODE_ENV", "production");
    let setCookie = "";
    try {
      const loginHandler = createLoginHandler(db.prisma, TEST_SECRET);
      const loginRes = await loginHandler(
        new NextRequest("https://app.example.com/api/v1/auth/login", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            host: "app.example.com",
            origin: "https://app.example.com",
          },
          body: JSON.stringify({
            loginId: "sec_driver",
            password: "Pass@1234",
            client: "web",
          }),
        }),
      );
      expect(loginRes.status).toBe(200);
      setCookie = loginRes.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("vkm_session=");
      expect(setCookie.toLowerCase()).toContain("httponly");
      expect(setCookie.toLowerCase()).toContain("samesite=lax");
      expect(setCookie.toLowerCase()).toContain("path=/");
      expect(setCookie.toLowerCase()).toContain("secure");
    } finally {
      vi.unstubAllEnvs();
    }

    const cookiePair = setCookie.split(";")[0]!;
    const mutatingHandler = withApi(
      {
        auth: "required",
        prisma: db.prisma,
        rateLimit: { keyPrefix: "test:write", maxRequests: 2, windowMs: 60_000 },
      },
      async () => ({ data: { ok: true } }),
    );

    // Foreign Origin on cookie-authenticated POST -> 403 FORBIDDEN
    const foreignRes = await mutatingHandler(
      new NextRequest("http://localhost:3000/api/v1/test", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "https://evil.example",
          cookie: cookiePair,
        },
      }),
    );
    expect(foreignRes.status).toBe(403);

    // Missing Origin on cookie-authenticated POST -> 403 FORBIDDEN
    const missingOriginRes = await mutatingHandler(
      new NextRequest("http://localhost:3000/api/v1/test", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          cookie: cookiePair,
        },
      }),
    );
    expect(missingOriginRes.status).toBe(403);

    // Same-origin POST succeeds twice, 3rd hits 429 RATE_LIMITED
    const makeOkReq = () =>
      new NextRequest("http://localhost:3000/api/v1/test", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: cookiePair,
        },
      });

    expect((await mutatingHandler(makeOkReq())).status).toBe(200);
    expect((await mutatingHandler(makeOkReq())).status).toBe(200);
    const rateLimitedRes = await mutatingHandler(makeOkReq());
    expect(rateLimitedRes.status).toBe(429);
  });
});
