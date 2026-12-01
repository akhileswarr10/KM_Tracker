import {
  AppError,
  createMaintenanceRecord,
  listMaintenanceRecords,
  updateMaintenanceRecord,
  type ServiceContext,
} from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import {
  createMaintenanceSchema,
  listMaintenanceQuerySchema,
  updateMaintenanceSchema,
} from "@vkm/validators";
import { withApi } from "./with-api";

function toServiceCtx(ctx: {
  user: NonNullable<Parameters<typeof listMaintenanceRecords>[1]["user"]> | null;
  sessionId: string | null;
  requestId: string;
}): ServiceContext {
  return {
    user: ctx.user!,
    sessionId: ctx.sessionId!,
    requestId: ctx.requestId,
  };
}

export function createListMaintenanceHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ request, prisma: db, user, sessionId, requestId }) => {
      const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
      const parsed = listMaintenanceQuerySchema.safeParse(searchParams);
      if (!parsed.success) {
        throw new AppError("VALIDATION_FAILED", "Invalid query parameters", {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }

      const result = await listMaintenanceRecords(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        parsed.data,
      );

      return {
        data: result.items,
        meta: result.meta,
      };
    },
  );
}

export function createCreateMaintenanceHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: createMaintenanceSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const created = await createMaintenanceRecord(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        {
          vehicleId: body.vehicleId,
          type: body.type,
          serviceDate: body.serviceDate,
          odometerKm: body.odometerKm,
          cost: body.cost,
          expenseCategory: body.expenseCategory,
          provider: body.provider,
          nextServiceKm: body.nextServiceKm,
          nextServiceDate: body.nextServiceDate,
          description: body.description,
          receiptAttachmentId: body.receiptAttachmentId,
        },
      );
      return {
        data: created,
        status: 201,
      };
    },
  );
}

export function createUpdateMaintenanceHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: updateMaintenanceSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Maintenance record not found");
      }
      const updated = await updateMaintenanceRecord(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
        {
          type: body.type,
          serviceDate: body.serviceDate,
          odometerKm: body.odometerKm,
          cost: body.cost,
          expenseCategory: body.expenseCategory,
          provider: body.provider,
          nextServiceKm: body.nextServiceKm,
          nextServiceDate: body.nextServiceDate,
          description: body.description,
        },
      );
      return { data: updated };
    },
  );
}
