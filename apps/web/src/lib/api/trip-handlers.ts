import {
  AppError,
  adminCloseTrip,
  bulkConfirmReviews,
  correctTrip,
  endTrip,
  endTripUnknown,
  getActiveTrip,
  getAdminHomeCounts,
  getReviewQueue,
  getTripById,
  listStaleActiveTrips,
  listTrips,
  resolveTripReview,
  startTrip,
  voidTrip,
  type ServiceContext,
} from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import {
  adminCloseTripSchema,
  bulkConfirmReviewsSchema,
  correctTripSchema,
  endTripSchema,
  listTripsQuerySchema,
  resolveReviewSchema,
  startTripSchema,
  voidTripSchema,
} from "@vkm/validators";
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
      rateLimit: { keyPrefix: "write:trip", maxRequests: 120, windowMs: 60_000 },
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const trip = await startTrip(db, toServiceCtx({ user, sessionId, requestId }), {
        vehicleId: body.vehicleId,
        startKm: body.startKm,
        destination: body.destination,
        odometerPhotoId: body.odometerPhotoId,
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
        odometerPhotoId: body.odometerPhotoId,
      });
      return { data: closed };
    },
  );
}

export function createReviewQueueHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId }) => {
      const result = await getReviewQueue(db, toServiceCtx({ user, sessionId, requestId }));
      return { data: result };
    },
  );
}

export function createBulkConfirmReviewsHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      bodySchema: bulkConfirmReviewsSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const result = await bulkConfirmReviews(db, toServiceCtx({ user, sessionId, requestId }), {
        tripIds: body.tripIds,
        note: body.note,
      });
      return { data: result };
    },
  );
}

export function createResolveReviewHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: resolveReviewSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }
      const resolved = await resolveTripReview(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
        {
          endKm: body.endKm,
          note: body.note,
          overrideBound: body.overrideBound,
          acknowledgeUnresolved: body.acknowledgeUnresolved,
        },
      );
      return { data: resolved };
    },
  );
}

export function createCorrectTripHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: correctTripSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }
      const corrected = await correctTrip(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
        {
          startKm: body.startKm,
          endKm: body.endKm,
          destination: body.destination,
          reason: body.reason,
        },
      );
      return { data: corrected };
    },
  );
}

export function createVoidTripHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: voidTripSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }
      const voided = await voidTrip(db, toServiceCtx({ user, sessionId, requestId }), id, {
        reason: body.reason,
      });
      return { data: voided };
    },
  );
}

export function createEndTripUnknownHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      idempotent: true,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }
      const trip = await endTripUnknown(db, toServiceCtx({ user, sessionId, requestId }), id);
      return { data: trip };
    },
  );
}

export function createStaleTripsHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId }) => {
      const ctx = toServiceCtx({ user, sessionId, requestId });
      const [items, counts] = await Promise.all([
        listStaleActiveTrips(db, ctx),
        getAdminHomeCounts(db, ctx),
      ]);
      return {
        data: {
          items,
          counts,
        },
      };
    },
  );
}

export function createAdminCloseTripHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: adminCloseTripSchema,
      idempotent: true,
      routeKey: "POST /trips/:id/admin-close",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }
      const trip = await adminCloseTrip(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
        body,
      );
      return { data: trip };
    },
  );
}
