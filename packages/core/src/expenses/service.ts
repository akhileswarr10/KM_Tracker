import {
  Prisma,
  type Expense,
  type ExpenseCategory,
  type PrismaClient,
} from "@vkm/db";
import { audit } from "../audit";
import { requireAdmin, requireAuth, type ServiceContext } from "../auth";
import { AppError } from "../errors";

const DRIVER_ALLOWED_CATEGORIES: ReadonlySet<ExpenseCategory> = new Set(["FUEL", "OTHER"]);

const ALL_CATEGORIES: readonly ExpenseCategory[] = [
  "FUEL",
  "MAINTENANCE",
  "REPAIRS",
  "INSURANCE",
  "PUC",
  "TYRES",
  "OTHER",
];

const EXPENSE_INCLUDE = {
  vehicle: {
    select: {
      id: true,
      registrationNo: true,
      name: true,
    },
  },
  addedBy: {
    select: {
      id: true,
      name: true,
      loginId: true,
    },
  },
} as const;

export type ExpenseWithRelations = Prisma.ExpenseGetPayload<{
  include: typeof EXPENSE_INCLUDE;
}>;

export interface SerializedExpense {
  id: string;
  vehicleId: string;
  category: ExpenseCategory;
  amount: string;
  expenseDate: string;
  addedById: string;
  description: string | null;
  voidedAt: string | null;
  voidedById: string | null;
  voidReason: string | null;
  createdAt: string;
  vehicle?: {
    id: string;
    registrationNo: string;
    name: string;
  };
  addedBy?: {
    id: string;
    name: string;
    loginId: string;
  };
}

export interface CreateExpenseInput {
  vehicleId: string;
  category: ExpenseCategory;
  amount: string;
  expenseDate: string;
  description?: string | undefined;
}

export interface UpdateExpenseInput {
  vehicleId?: string | undefined;
  category?: ExpenseCategory | undefined;
  amount?: string | undefined;
  expenseDate?: string | undefined;
  description?: string | null | undefined;
}

export interface VoidExpenseInput {
  reason: string;
}

export interface ListExpensesInput {
  vehicleId?: string | undefined;
  category?: ExpenseCategory | undefined;
  from?: string | undefined;
  to?: string | undefined;
  includeVoided?: boolean | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

export interface ExpenseTotals {
  totalAmount: string;
  count: number;
  byCategory: Record<ExpenseCategory, string>;
}

/**
 * Sum decimal amounts using exact Decimal arithmetic (EX-1, never floats).
 */
export function sumExpenseAmounts(amounts: ReadonlyArray<Prisma.Decimal | string>): string {
  let total = new Prisma.Decimal(0);
  for (const raw of amounts) {
    total = total.add(new Prisma.Decimal(raw));
  }
  return total.toFixed(2);
}

function toUtcDateOnly(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T00:00:00.000Z`);
}

function serializeExpense(expense: ExpenseWithRelations): SerializedExpense {
  return {
    id: expense.id,
    vehicleId: expense.vehicleId,
    category: expense.category,
    amount: expense.amount.toFixed(2),
    expenseDate: expense.expenseDate.toISOString().slice(0, 10),
    addedById: expense.addedById,
    description: expense.description,
    voidedAt: expense.voidedAt ? expense.voidedAt.toISOString() : null,
    voidedById: expense.voidedById,
    voidReason: expense.voidReason,
    createdAt: expense.createdAt.toISOString(),
    vehicle: expense.vehicle,
    addedBy: expense.addedBy,
  };
}

function toExpenseAuditSnapshot(expense: Expense) {
  return {
    id: expense.id,
    vehicleId: expense.vehicleId,
    category: expense.category,
    amount: expense.amount.toFixed(2),
    expenseDate: expense.expenseDate.toISOString().slice(0, 10),
    addedById: expense.addedById,
    description: expense.description,
    voidedAt: expense.voidedAt ? expense.voidedAt.toISOString() : null,
    voidedById: expense.voidedById,
    voidReason: expense.voidReason,
  };
}

function parsePositiveDecimal(amount: string): Prisma.Decimal {
  const dec = new Prisma.Decimal(amount);
  if (dec.lte(0)) {
    throw new AppError("VALIDATION_FAILED", "Amount must be greater than zero");
  }
  return new Prisma.Decimal(dec.toFixed(2));
}

/**
 * Create an expense record (EX-1, EX-2, AU-1, AU-4).
 * Drivers may only add FUEL and OTHER expenses; admins may add any category.
 */
export async function createExpense(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: CreateExpenseInput,
): Promise<SerializedExpense> {
  const actor = requireAuth(ctx.user);

  // EX-2: Drivers may add FUEL and OTHER expenses only
  if (actor.role === "DRIVER" && !DRIVER_ALLOWED_CATEGORIES.has(input.category)) {
    throw new AppError("FORBIDDEN", "Drivers may only add Fuel or Other expenses");
  }

  const decimalAmount = parsePositiveDecimal(input.amount);
  const expenseDate = toUtcDateOnly(input.expenseDate);
  const description = input.description?.trim() ? input.description.trim() : null;

  return prisma.$transaction(async (tx) => {
    const vehicle = await tx.vehicle.findUnique({
      where: { id: input.vehicleId },
      select: { id: true },
    });
    if (!vehicle) {
      throw new AppError("NOT_FOUND", "Vehicle not found");
    }

    const created = await tx.expense.create({
      data: {
        vehicleId: input.vehicleId,
        category: input.category,
        amount: decimalAmount,
        expenseDate,
        addedById: actor.id,
        description,
      },
      include: EXPENSE_INCLUDE,
    });

    await audit.record(tx, {
      actorId: actor.id,
      action: "EXPENSE_CREATED",
      entityType: "Expense",
      entityId: created.id,
      after: toExpenseAuditSnapshot(created),
      requestId: ctx.requestId,
    });

    return serializeExpense(created);
  });
}

/**
 * Update an expense (Admin only; EX-1, EX-3, AU-1, AU-4).
 */
export async function updateExpense(
  prisma: PrismaClient,
  ctx: ServiceContext,
  expenseId: string,
  input: UpdateExpenseInput,
): Promise<SerializedExpense> {
  const admin = requireAdmin(ctx);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.expense.findUnique({
      where: { id: expenseId },
    });
    if (!existing) {
      throw new AppError("NOT_FOUND", "Expense not found");
    }
    if (existing.voidedAt !== null) {
      throw new AppError("VALIDATION_FAILED", "Voided expenses cannot be edited");
    }

    if (input.vehicleId !== undefined) {
      const vehicle = await tx.vehicle.findUnique({
        where: { id: input.vehicleId },
        select: { id: true },
      });
      if (!vehicle) {
        throw new AppError("NOT_FOUND", "Vehicle not found");
      }
    }

    const updated = await tx.expense.update({
      where: { id: expenseId },
      data: {
        ...(input.vehicleId !== undefined ? { vehicleId: input.vehicleId } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.amount !== undefined ? { amount: parsePositiveDecimal(input.amount) } : {}),
        ...(input.expenseDate !== undefined
          ? { expenseDate: toUtcDateOnly(input.expenseDate) }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim() ? input.description.trim() : null }
          : {}),
      },
      include: EXPENSE_INCLUDE,
    });

    await audit.record(tx, {
      actorId: admin.id,
      action: "EXPENSE_UPDATED",
      entityType: "Expense",
      entityId: updated.id,
      before: toExpenseAuditSnapshot(existing),
      after: toExpenseAuditSnapshot(updated),
      requestId: ctx.requestId,
    });

    return serializeExpense(updated);
  });
}

/**
 * Soft-void an expense with a required reason (Admin only; EX-3, AU-1, AU-4).
 */
export async function voidExpense(
  prisma: PrismaClient,
  ctx: ServiceContext,
  expenseId: string,
  input: VoidExpenseInput,
): Promise<SerializedExpense> {
  const admin = requireAdmin(ctx);
  const reason = input.reason.trim();
  if (!reason) {
    throw new AppError("REASON_REQUIRED", "A reason is required to void an expense");
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.expense.findUnique({
      where: { id: expenseId },
    });
    if (!existing) {
      throw new AppError("NOT_FOUND", "Expense not found");
    }
    if (existing.voidedAt !== null) {
      throw new AppError("VALIDATION_FAILED", "Expense is already voided");
    }

    const voided = await tx.expense.update({
      where: { id: expenseId },
      data: {
        voidedAt: new Date(),
        voidedById: admin.id,
        voidReason: reason,
      },
      include: EXPENSE_INCLUDE,
    });

    await audit.record(tx, {
      actorId: admin.id,
      action: "EXPENSE_VOIDED",
      entityType: "Expense",
      entityId: voided.id,
      before: toExpenseAuditSnapshot(existing),
      after: toExpenseAuditSnapshot(voided),
      reason,
      requestId: ctx.requestId,
    });

    return serializeExpense(voided);
  });
}

/**
 * List expenses with filters and exact Decimal totals (Admin only; EX-1, EX-3).
 * Voided expenses are excluded from totals even when includeVoided is true.
 */
export async function listExpenses(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: ListExpensesInput = {},
): Promise<{
  items: SerializedExpense[];
  meta: { page: number; pageSize: number; total: number };
  totals: ExpenseTotals;
}> {
  requireAdmin(ctx);

  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 25;

  const dateFilter: Prisma.DateTimeFilter = {};
  if (input.from) {
    dateFilter.gte = toUtcDateOnly(input.from);
  }
  if (input.to) {
    dateFilter.lte = toUtcDateOnly(input.to);
  }

  const baseWhere: Prisma.ExpenseWhereInput = {
    ...(input.vehicleId ? { vehicleId: input.vehicleId } : {}),
    ...(input.category ? { category: input.category } : {}),
    ...(input.from || input.to ? { expenseDate: dateFilter } : {}),
  };

  const listWhere: Prisma.ExpenseWhereInput = {
    ...baseWhere,
    ...(input.includeVoided ? {} : { voidedAt: null }),
  };

  // EX-3: Voided expenses are always excluded from totals
  const totalsWhere: Prisma.ExpenseWhereInput = {
    ...baseWhere,
    voidedAt: null,
  };

  const [rows, total, nonVoidedForTotals] = await Promise.all([
    prisma.expense.findMany({
      where: listWhere,
      include: EXPENSE_INCLUDE,
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.expense.count({ where: listWhere }),
    prisma.expense.findMany({
      where: totalsWhere,
      select: { category: true, amount: true },
    }),
  ]);

  let grandTotal = new Prisma.Decimal(0);
  const categoryTotals: Record<ExpenseCategory, Prisma.Decimal> = {
    FUEL: new Prisma.Decimal(0),
    MAINTENANCE: new Prisma.Decimal(0),
    REPAIRS: new Prisma.Decimal(0),
    INSURANCE: new Prisma.Decimal(0),
    PUC: new Prisma.Decimal(0),
    TYRES: new Prisma.Decimal(0),
    OTHER: new Prisma.Decimal(0),
  };

  for (const row of nonVoidedForTotals) {
    grandTotal = grandTotal.add(row.amount);
    categoryTotals[row.category] = categoryTotals[row.category].add(row.amount);
  }

  const byCategory = {} as Record<ExpenseCategory, string>;
  for (const cat of ALL_CATEGORIES) {
    byCategory[cat] = categoryTotals[cat].toFixed(2);
  }

  return {
    items: rows.map(serializeExpense),
    meta: { page, pageSize, total },
    totals: {
      totalAmount: grandTotal.toFixed(2),
      count: nonVoidedForTotals.length,
      byCategory,
    },
  };
}
