import {
  AppError,
  endTrip,
  getActiveTrip,
  getTripById,
  listTrips,
  startTrip,
  type ServiceContext,
} from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import { endTripSchema, listTripsQuerySchema, startTripSchema } from "@vkm/validators";
import { withApi } from "./with-api";

function toServiceCtx(ctx: {
  user: NonNullable<Parameters<typeof getActiveTrip>[1]["user"]> | null;
  sessionId: string | null;
  requestId: string;
}): ServiceContext {
  return {
    user: ctx.user!,
    sessionId: ctx.sessionId!,
    requestId: ctx.requestId,
  };
}

export function createActiveTripHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId }) => {
      const trip = await getActiveTrip(db, toServiceCtx({ user, sessionId, requestId }));
      return { data: trip };
    },
  );
}

export function createListTripsHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ request, prisma: db, user, sessionId, requestId }) => {
      const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
      const parsed = listTripsQuerySchema.safeParse(searchParams);
      if (!parsed.success) {
        throw new AppError("VALIDATION_FAILED", "Invalid query parameters", {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }

      const result = await listTrips(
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

export function createGetTripHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }
      const trip = await getTripById(db, toServiceCtx({ user, sessionId, requestId }), id);
      return { data: trip };
    },
  );
}

export function createStartTripHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      idempotent: true,
      bodySchema: startTripSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const trip = await startTrip(db, toServiceCtx({ user, sessionId, requestId }), {
        vehicleId: body.vehicleId,
        startKm: body.startKm,
        destination: body.destination,
        confirmCloseOpenTripId: body.confirmCloseOpenTripId,
        handoverCondition: body.handoverCondition,
        handoverNotes: body.handoverNotes,
      });
      return {
        data: trip,
        status: 201,
      };
    },
  );
}

export function createEndTripHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      idempotent: true,
      bodySchema: endTripSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }
      const closed = await endTrip(db, toServiceCtx({ user, sessionId, requestId }), id, {
        endKm: body.endKm,
      });
      return { data: closed };
    },
  );
}
