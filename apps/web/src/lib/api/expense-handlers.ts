import {
  AppError,
  createExpense,
  listExpenses,
  updateExpense,
  voidExpense,
  type ServiceContext,
} from "@vkm/core";
import type { PrismaClient } from "@vkm/db";
import {
  createExpenseSchema,
  listExpensesQuerySchema,
  updateExpenseSchema,
  voidExpenseSchema,
} from "@vkm/validators";
import { withApi } from "./with-api";

function toServiceCtx(ctx: {
  user: NonNullable<Parameters<typeof listExpenses>[1]["user"]> | null;
  sessionId: string | null;
  requestId: string;
}): ServiceContext {
  return {
    user: ctx.user!,
    sessionId: ctx.sessionId!,
    requestId: ctx.requestId,
  };
}

export function createListExpensesHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ request, prisma: db, user, sessionId, requestId }) => {
      const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
      const parsed = listExpensesQuerySchema.safeParse(searchParams);
      if (!parsed.success) {
        throw new AppError("VALIDATION_FAILED", "Invalid query parameters", {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }

      const result = await listExpenses(
        db,
        toServiceCtx({ user, sessionId, requestId }),
        parsed.data,
      );

      return {
        data: result.items,
        meta: {
          ...result.meta,
          totals: result.totals,
        },
      };
    },
  );
}

export function createCreateExpenseHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      idempotent: true,
      bodySchema: createExpenseSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, body }) => {
      const created = await createExpense(db, toServiceCtx({ user, sessionId, requestId }), {
        vehicleId: body.vehicleId,
        category: body.category,
        amount: body.amount,
        expenseDate: body.expenseDate,
        description: body.description,
      });
      return {
        data: created,
        status: 201,
      };
    },
  );
}

export function createUpdateExpenseHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: updateExpenseSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Expense not found");
      }
      const updated = await updateExpense(db, toServiceCtx({ user, sessionId, requestId }), id, {
        vehicleId: body.vehicleId,
        category: body.category,
        amount: body.amount,
        expenseDate: body.expenseDate,
        description: body.description,
      });
      return { data: updated };
    },
  );
}

export function createVoidExpenseHandler(prisma?: PrismaClient) {
  return withApi(
    {
      auth: "required",
      requiredRole: "ADMIN",
      bodySchema: voidExpenseSchema,
      ...(prisma !== undefined ? { prisma } : {}),
    },
    async ({ prisma: db, user, sessionId, requestId, params, body }) => {
      const id = params["id"];
      if (!id) {
        throw new AppError("NOT_FOUND", "Expense not found");
      }
      const voided = await voidExpense(db, toServiceCtx({ user, sessionId, requestId }), id, {
        reason: body.reason,
      });
      return { data: voided };
    },
  );
}
