import {
  AppError,
  createManualHandover,
  listHandoverRecords,
  listVehicleIssues,
  reportVehicleIssue,
  updateIssueStatus,
  type ServiceContext,
} from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import {
  createHandoverSchema,
  createIssueSchema,
  listHandoversQuerySchema,
  listIssuesQuerySchema,
  updateIssueStatusSchema,
} from "@vkm/validators";
import { withApi } from "./with-api";

function toServiceCtx(ctx: {
  user: NonNullable<Parameters<typeof listHandoverRecords>[1]["user"]> | null;
  sessionId: string | null;
  requestId: string;
}): ServiceContext {
  return {
    user: ctx.user!,
    sessionId: ctx.sessionId!,
    requestId: ctx.requestId,
  };
}

export function createListHandoversHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ request, prisma: db, user, sessionId, requestId }) => {
      const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
      const parsed = listHandoversQuerySchema.safeParse(searchParams);
      if (!parsed.success) {
        throw new AppError("VALIDATION_FAILED", "Invalid query parameters", {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }
      const result = await listHandoverRecords(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        parsed.data,
      );
      return { data: result.items, meta: result.meta };
    },
  );
}

export function createCreateHandoverHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: createHandoverSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const created = await createManualHandover(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        {
          vehicleId: body.vehicleId,
          fromDriverId: body.fromDriverId,
          toDriverId: body.toDriverId,
          odometerKm: body.odometerKm,
          handoverAt: body.handoverAt,
          fuelLevel: body.fuelLevel,
          condition: body.condition,
          notes: body.notes,
          conditionPhotoId: body.conditionPhotoId,
        },
      );
      return { data: created, status: 201 };
    },
  );
}

export function createListIssuesHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ request, prisma: db, user, sessionId, requestId }) => {
      const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
      const parsed = listIssuesQuerySchema.safeParse(searchParams);
      if (!parsed.success) {
        throw new AppError("VALIDATION_FAILED", "Invalid query parameters", {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }
      const result = await listVehicleIssues(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        parsed.data,
      );
      return { data: result.items, meta: result.meta };
    },
  );
}

export function createReportIssueHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      bodySchema: createIssueSchema,
      rateLimit: { keyPrefix: "write:issue", maxRequests: 120, windowMs: 60_000 },
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const created = await reportVehicleIssue(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        {
          vehicleId: body.vehicleId,
          title: body.title,
          description: body.description,
          photoAttachmentId: body.photoAttachmentId,
        },
      );
      return { data: created, status: 201 };
    },
  );
}

export function createUpdateIssueStatusHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: updateIssueStatusSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Vehicle issue not found");
      }
      const updated = await updateIssueStatus(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
        { status: body.status },
      );
      return { data: updated };
    },
  );
}
