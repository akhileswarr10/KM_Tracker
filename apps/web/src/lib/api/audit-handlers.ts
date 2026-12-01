import { listAuditLogs, type ServiceContext } from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import { listAuditQuerySchema } from "@vkm/validators";
import { withApi } from "./with-api";

export function createListAuditLogsHandler(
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
      const sp = ctx.request.nextUrl.searchParams;
      const parsed = listAuditQuerySchema.parse({
        ...(sp.get("actorId") ? { actorId: sp.get("actorId") } : {}),
        ...(sp.get("entityType") ? { entityType: sp.get("entityType") } : {}),
        ...(sp.get("entityId") ? { entityId: sp.get("entityId") } : {}),
        ...(sp.get("action") ? { action: sp.get("action") } : {}),
        ...(sp.get("from") ? { from: sp.get("from") } : {}),
        ...(sp.get("to") ? { to: sp.get("to") } : {}),
        ...(sp.get("page") ? { page: sp.get("page") } : {}),
        ...(sp.get("pageSize") ? { pageSize: sp.get("pageSize") } : {}),
      });

      const serviceCtx: ServiceContext = {
        user: ctx.user!,
        sessionId: ctx.sessionId!,
        requestId: ctx.requestId,
      };
      const result = await listAuditLogs(ctx.prisma, serviceCtx, parsed);
      return {
        data: result.items,
        meta: result.meta,
      };
    },
  );
}
