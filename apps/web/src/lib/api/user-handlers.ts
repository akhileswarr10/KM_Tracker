import {
  AppError,
  createUserAccount,
  deactivateUserAccount,
  listUsers,
  resetUserPassword,
  updateUserAccount,
  type ServiceContext,
} from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import { createUserSchema, listUsersQuerySchema, updateUserSchema } from "@vkm/validators";
import { withApi } from "./with-api";

function toServiceCtx(ctx: {
  user: NonNullable<Parameters<typeof listUsers>[1]["user"]> | null;
  sessionId: string | null;
  requestId: string;
}): ServiceContext {
  return {
    user: ctx.user!,
    sessionId: ctx.sessionId!,
    requestId: ctx.requestId,
  };
}

export function createListUsersHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ request, prisma: db, user, sessionId, requestId }) => {
      const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
      const parsed = listUsersQuerySchema.safeParse(searchParams);
      if (!parsed.success) {
        throw new AppError("VALIDATION_FAILED", "Invalid query parameters", {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }

      const result = await listUsers(db, toServiceCtx({ user, sessionId, requestId }), parsed.data);
      return {
        data: result.items,
        meta: result.meta,
      };
    },
  );
}

export function createCreateUserHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: createUserSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const result = await createUserAccount(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        body,
      );
      return {
        data: result,
        status: 201,
      };
    },
  );
}

export function createUpdateUserHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: updateUserSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "User not found");
      }
      const updated = await updateUserAccount(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
        body,
      );
      return { data: updated };
    },
  );
}

export function createResetUserPasswordHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "User not found");
      }
      const result = await resetUserPassword(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
      );
      return { data: result };
    },
  );
}

export function createDeactivateUserHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "User not found");
      }
      const updated = await deactivateUserAccount(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        id,
      );
      return { data: updated };
    },
  );
}
