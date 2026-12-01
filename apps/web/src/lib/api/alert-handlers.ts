import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  listNotifications,
  markNotificationRead,
  runAlertsJob,
  type ServiceContext,
} from "@vkm/core";
import { getPrismaClient, type PrismaClient } from "@vkm/db";
import { withApi } from "./with-api";

function safeSecretEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * GET /api/v1/internal/cron/alerts
 * Protected strictly by Authorization: Bearer $CRON_SECRET (not a user session).
 */
export function createCronAlertsHandler(
  prisma?: PrismaClient,
  cronSecretOverride?: string,
) {
  return async (request: NextRequest): Promise<NextResponse> => {
    const expectedSecret = cronSecretOverride ?? process.env["CRON_SECRET"];
    if (!expectedSecret || expectedSecret.trim().length < 16) {
      return NextResponse.json(
        {
          error: {
            code: "INTERNAL_ERROR",
            message: "CRON_SECRET is not configured.",
          },
        },
        { status: 500 },
      );
    }

    const authHeader = request.headers.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    const providedToken = match?.[1]?.trim();

    if (!providedToken || !safeSecretEquals(providedToken, expectedSecret)) {
      return NextResponse.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message: "Valid cron bearer secret required.",
          },
        },
        { status: 401 },
      );
    }

    const db = prisma ?? getPrismaClient();
    const result = await runAlertsJob(db);
    return NextResponse.json({ data: result }, { status: 200 });
  };
}

export function createListNotificationsHandler(
  prisma?: PrismaClient,
  sessionSecret?: string,
) {
  return withApi(
    {
      auth: "required",
      ...(prisma ? { prisma } : {}),
      ...(sessionSecret ? { sessionSecret } : {}),
    },
    async (ctx) => {
      const serviceCtx: ServiceContext = {
        user: ctx.user!,
        sessionId: ctx.sessionId!,
        requestId: ctx.requestId,
      };
      const data = await listNotifications(ctx.prisma, serviceCtx);
      return { data };
    },
  );
}

export function createMarkNotificationReadHandler(
  prisma?: PrismaClient,
  sessionSecret?: string,
) {
  return withApi(
    {
      auth: "required",
      ...(prisma ? { prisma } : {}),
      ...(sessionSecret ? { sessionSecret } : {}),
    },
    async (ctx) => {
      const serviceCtx: ServiceContext = {
        user: ctx.user!,
        sessionId: ctx.sessionId!,
        requestId: ctx.requestId,
      };
      const id = ctx.params["id"] ?? "";
      const data = await markNotificationRead(ctx.prisma, serviceCtx, id);
      return { data };
    },
  );
}
