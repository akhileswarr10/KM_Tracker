import { getAdminDashboard, getDriverDashboard, type ServiceContext } from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import { withApi } from "./with-api";

export function createGetAdminDashboardHandler(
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
      const data = await getAdminDashboard(ctx.prisma, serviceCtx);
      return { data };
    },
  );
}

export function createGetDriverDashboardHandler(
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
      const data = await getDriverDashboard(ctx.prisma, serviceCtx);
      return { data };
    },
  );
}
