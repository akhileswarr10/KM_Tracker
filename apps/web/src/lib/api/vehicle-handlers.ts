import {
  AppError,
  correctVehicleOdometer,
  createVehicle,
  deactivateVehicle,
  getVehicle,
  getVehicleMileage,
  listAvailableVehicles,
  listVehicles,
  loadVehicleTimeline,
  requireAdmin,
  updateVehicle,
  type ServiceContext,
} from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import {
  correctVehicleOdometerSchema,
  createVehicleSchema,
  listVehiclesQuerySchema,
  updateVehicleSchema,
} from "@vkm/validators";
import { withApi } from "./with-api";

function toServiceCtx(ctx: {
  user: NonNullable<Parameters<typeof createVehicle>[1]["user"]> | null;
  sessionId: string | null;
  requestId: string;
}): ServiceContext {
  return {
    user: ctx.user!,
    sessionId: ctx.sessionId!,
    requestId: ctx.requestId,
  };
}

export function createListVehiclesHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ request, prisma: db, user, sessionId, requestId }) => {
      const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
      const parsed = listVehiclesQuerySchema.safeParse(searchParams);
      if (!parsed.success) {
        throw new AppError("VALIDATION_FAILED", "Invalid query parameters", {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }

      const result = await listVehicles(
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

export function createCreateVehicleHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: createVehicleSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const created = await createVehicle(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        body,
      );
      return {
        data: created,
        status: 201,
      };
    },
  );
}

export function createAvailableVehiclesHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId }) => {
      const items = await listAvailableVehicles(db, toServiceCtx({ user, sessionId, requestId }));
      return { data: items };
    },
  );
}

export function createGetVehicleHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Vehicle not found");
      }
      const vehicle = await getVehicle(db, toServiceCtx({ user, sessionId, requestId }), id);
      return { data: vehicle };
    },
  );
}

export function createUpdateVehicleHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: updateVehicleSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Vehicle not found");
      }
      const updated = await updateVehicle(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
        body,
      );
      return { data: updated };
    },
  );
}

export function createDeactivateVehicleHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Vehicle not found");
      }
      const updated = await deactivateVehicle(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
      );
      return { data: updated };
    },
  );
}

export function createVehicleMileageHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Vehicle not found");
      }
      const mileage = await getVehicleMileage(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
      );
      return { data: mileage };
    },
  );
}

export function createVehicleOdometerTimelineHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params }) => {
      requireAdmin(toServiceCtx({ user, sessionId, requestId }));
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Vehicle not found");
      }
      const vehicle = await db.vehicle.findUnique({ where: { id }, select: { id: true } });
      if (!vehicle) {
        throw new AppError("NOT_FOUND", "Vehicle not found");
      }
      const timeline = await loadVehicleTimeline(db, id);
      return { data: timeline };
    },
  );
}

export function createVehicleOdometerCorrectionHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: correctVehicleOdometerSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Vehicle not found");
      }
      const updated = await correctVehicleOdometer(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
        body,
      );
      return { data: updated };
    },
  );
}
