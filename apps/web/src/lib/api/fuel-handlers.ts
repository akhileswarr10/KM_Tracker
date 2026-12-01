import {
  AppError,
  createFuelRecord,
  listFuelRecords,
  updateFuelRecord,
  voidFuelRecord,
  type ServiceContext,
} from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import {
  createFuelSchema,
  listFuelQuerySchema,
  updateFuelSchema,
  voidFuelSchema,
} from "@vkm/validators";
import { withApi } from "./with-api";

function toServiceCtx(ctx: {
  user: NonNullable<Parameters<typeof listFuelRecords>[1]["user"]> | null;
  sessionId: string | null;
  requestId: string;
}): ServiceContext {
  return {
    user: ctx.user!,
    sessionId: ctx.sessionId!,
    requestId: ctx.requestId,
  };
}

export function createListFuelHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ request, prisma: db, user, sessionId, requestId }) => {
      const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
      const parsed = listFuelQuerySchema.safeParse(searchParams);
      if (!parsed.success) {
        throw new AppError("VALIDATION_FAILED", "Invalid query parameters", {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }

      const result = await listFuelRecords(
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

export function createCreateFuelHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      idempotent: true,
      bodySchema: createFuelSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const created = await createFuelRecord(db, toServiceCtx({ user, sessionId, requestId }), {
        vehicleId: body.vehicleId,
        odometerKm: body.odometerKm,
        filledAt: body.filledAt,
        litres: body.litres,
        pricePerLitre: body.pricePerLitre,
        totalAmount: body.totalAmount,
        tankType: body.tankType,
        atReserve: body.atReserve,
        kmOnReserve: body.kmOnReserve,
        notes: body.notes,
      });
      return {
        data: created,
        status: 201,
      };
    },
  );
}

export function createUpdateFuelHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      bodySchema: updateFuelSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Fuel record not found");
      }
      const updated = await updateFuelRecord(db, toServiceCtx({ user, sessionId, requestId }), id, {
        odometerKm: body.odometerKm,
        filledAt: body.filledAt,
        litres: body.litres,
        pricePerLitre: body.pricePerLitre,
        totalAmount: body.totalAmount,
        tankType: body.tankType,
        atReserve: body.atReserve,
        kmOnReserve: body.kmOnReserve,
        notes: body.notes,
      });
      return { data: updated };
    },
  );
}

export function createVoidFuelHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: voidFuelSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Fuel record not found");
      }
      const voided = await voidFuelRecord(db, toServiceCtx({ user, sessionId, requestId }), id, {
        reason: body.reason,
      });
      return { data: voided };
    },
  );
}
