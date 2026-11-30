import { changePassword, getEnv, login, logout } from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import { changePasswordSchema, loginSchema } from "@vkm/validators";
import { clearSessionCookie, setSessionCookie } from "./cookies";
import { withApi } from "./with-api";

export function createLoginHandler(prisma?: PrismaClient, rateLimitSecret?: string) {
  return withApi(
    {
      auth: "public",
      bodySchema: loginSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ request, requestId, prisma: db, logger, body }) => {
      const secret = rateLimitSecret ?? getEnv().SESSION_SECRET;
      const forwardedFor = request.headers.get("x-forwarded-for");
      const ip = forwardedFor?.split(",")[0]?.trim() ?? request.headers.get("x-real-ip") ?? undefined;
      const userAgent = request.headers.get("user-agent") ?? undefined;

      const result = await login(
        { prisma: db, rateLimitSecret: secret, logger },
        {
          requestId,
          ...(ip !== undefined ? { ip } : {}),
          ...(userAgent !== undefined ? { userAgent } : {}),
        },
        body,
      );

      if (result.kind === "WEB") {
        return {
          data: {
            user: result.user,
          },
          onResponse: (response) => {
            setSessionCookie(response, result.token, result.expiresAt);
          },
        };
      }

      return {
        data: {
          token: result.token,
          expiresAt: result.expiresAt.toISOString(),
          user: result.user,
        },
      };
    },
  );
}

export function createLogoutHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      allowMustChangePassword: true,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, sessionId, authSource }) => {
      if (sessionId) {
        await logout(db, sessionId);
      }
      return {
        data: { ok: true },
        ...(authSource === "cookie"
          ? {
              onResponse: (response) => {
                clearSessionCookie(response);
              },
            }
          : {}),
      };
    },
  );
}

export function createChangePasswordHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      allowMustChangePassword: true,
      bodySchema: changePasswordSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      await changePassword(
        db,
        {
          userId: user!.id,
          sessionId: sessionId!,
          requestId,
        },
        body,
      );
      return { data: { ok: true } };
    },
  );
}

export function createMeHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      allowMustChangePassword: true,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ user }) => {
      return {
        data: {
          user: {
            id: user!.id,
            loginId: user!.loginId,
            name: user!.name,
            phone: user!.phone ?? null,
          },
          role: user!.role,
          mustChangePassword: user!.mustChangePassword,
        },
      };
    },
  );
}
