import { Prisma, type MaintenanceRecord, type PrismaClient } from "@vkm/db";
import { linkPendingAttachmentInTx } from "../attachments";
import { audit } from "../audit";
import { requireAdmin, type ServiceContext } from "../auth";
import { AppError } from "../errors";
import {
  applyUpperBoundCL7,
  assertVehicleReadingAllowed,
  loadVehicleTimeline,
  validateTimelineReading,
} from "../odometer";
import { isServiceDueSoon } from "./due-soon";

const MAINTENANCE_INCLUDE = {
  vehicle: {
    select: {
      id: true,
      registrationNo: true,
      name: true,
      currentOdometer: true,
    },
  },
  expense: {
    select: {
      id: true,
      amount: true,
      category: true,
      voidedAt: true,
    },
  },
  attachments: {
    select: {
      id: true,
      kind: true,
      mime: true,
    },
  },
} as const;

export type MaintenanceWithRelations = Prisma.MaintenanceRecordGetPayload<{
  include: typeof MAINTENANCE_INCLUDE;
}>;

export interface SerializedMaintenanceRecord {
  id: string;
  vehicleId: string;
  type: string;
  serviceDate: string;
  odometerKm: number;
  expenseId: string | null;
  cost: string | null;
  expenseCategory: "MAINTENANCE" | "REPAIRS" | null;
  provider: string | null;
  nextServiceKm: number | null;
  nextServiceDate: string | null;
  description: string | null;
  dueSoon: boolean;
  dueByKm: boolean;
  dueByDate: boolean;
  createdAt: string;
  vehicle: {
    id: string;
    registrationNo: string;
    name: string;
    currentOdometer: number;
  };
  attachments: Array<{ id: string; kind: string; mime: string }>;
}

export interface CreateMaintenanceInput {
  vehicleId: string;
  type: string;
  serviceDate: string;
  odometerKm: number;
  cost?: string | undefined;
  expenseCategory?: "MAINTENANCE" | "REPAIRS" | undefined;
  provider?: string | undefined;
  nextServiceKm?: number | null | undefined;
  nextServiceDate?: string | null | undefined;
  description?: string | undefined;
  receiptAttachmentId?: string | undefined;
}

export interface UpdateMaintenanceInput {
  type?: string | undefined;
  serviceDate?: string | undefined;
  odometerKm?: number | undefined;
  cost?: string | null | undefined;
  expenseCategory?: "MAINTENANCE" | "REPAIRS" | undefined;
  provider?: string | null | undefined;
  nextServiceKm?: number | null | undefined;
  nextServiceDate?: string | null | undefined;
  description?: string | null | undefined;
}

export interface ListMaintenanceInput {
  vehicleId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

export interface MaintenanceDeps {
  now?: Date;
  onBeforeMaintenanceCreate?: () => Promise<void> | void;
}

function toUtcDateOnly(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T00:00:00.000Z`);
}

function serializeMaintenance(
  record: MaintenanceWithRelations,
  now?: Date,
): SerializedMaintenanceRecord {
  const due = isServiceDueSoon({
    currentOdometer: record.vehicle.currentOdometer,
    nextServiceKm: record.nextServiceKm,
    nextServiceDate: record.nextServiceDate,
    now,
  });

  const activeExpense =
    record.expense && record.expense.voidedAt === null ? record.expense : null;

  return {
    id: record.id,
    vehicleId: record.vehicleId,
    type: record.type,
    serviceDate: record.serviceDate.toISOString().slice(0, 10),
    odometerKm: record.odometerKm,
    expenseId: activeExpense ? activeExpense.id : null,
    cost: activeExpense ? activeExpense.amount.toFixed(2) : null,
    expenseCategory:
      activeExpense &&
      (activeExpense.category === "MAINTENANCE" || activeExpense.category === "REPAIRS")
        ? activeExpense.category
        : null,
    provider: record.provider,
    nextServiceKm: record.nextServiceKm,
    nextServiceDate: record.nextServiceDate
      ? record.nextServiceDate.toISOString().slice(0, 10)
      : null,
    description: record.description,
    dueSoon: due.dueSoon,
    dueByKm: due.dueByKm,
    dueByDate: due.dueByDate,
    createdAt: record.createdAt.toISOString(),
    vehicle: record.vehicle,
    attachments: record.attachments,
  };
}

function toMaintenanceAuditSnapshot(record: MaintenanceRecord, cost?: string | null) {
  return {
    id: record.id,
    vehicleId: record.vehicleId,
    type: record.type,
    serviceDate: record.serviceDate.toISOString().slice(0, 10),
    odometerKm: record.odometerKm,
    expenseId: record.expenseId,
    cost: cost ?? null,
    provider: record.provider,
    nextServiceKm: record.nextServiceKm,
    nextServiceDate: record.nextServiceDate
      ? record.nextServiceDate.toISOString().slice(0, 10)
      : null,
    description: record.description,
  };
}

/**
 * MN-1 / OD-2 / OD-3 / CL-7 / AU-1: Create a maintenance record, optional linked Expense
 * (MAINTENANCE or REPAIRS), optional receipt attachment, and update odometer/bounds in one tx.
 */
export async function createMaintenanceRecord(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: CreateMaintenanceInput,
  deps?: MaintenanceDeps,
): Promise<SerializedMaintenanceRecord> {
  const admin = requireAdmin(ctx);
  const serviceDate = toUtcDateOnly(input.serviceDate);
  const nextServiceDate = input.nextServiceDate ? toUtcDateOnly(input.nextServiceDate) : null;
  const provider = input.provider?.trim() || null;
  const description = input.description?.trim() || null;

  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Vehicle" WHERE id = ${input.vehicleId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError("NOT_FOUND", "Vehicle not found");
    }

    const vehicle = await tx.vehicle.findUniqueOrThrow({
      where: { id: input.vehicleId },
    });

    // OD-2: Validate maintenance reading on the odometer timeline
    await assertVehicleReadingAllowed(tx, vehicle, {
      readingKm: input.odometerKm,
      eventAt: serviceDate,
      isNow: false,
    });

    let expenseId: string | null = null;
    let expenseAmountStr: string | null = null;
    if (input.cost !== undefined) {
      const decCost = new Prisma.Decimal(input.cost);
      const expense = await tx.expense.create({
        data: {
          vehicleId: vehicle.id,
          category: input.expenseCategory ?? "MAINTENANCE",
          amount: decCost,
          expenseDate: serviceDate,
          addedById: admin.id,
          description: description ?? input.type.trim(),
        },
      });
      expenseId = expense.id;
      expenseAmountStr = expense.amount.toFixed(2);

      await audit.record(tx, {
        actorId: admin.id,
        action: "EXPENSE_CREATED",
        entityType: "Expense",
        entityId: expense.id,
        after: {
          id: expense.id,
          vehicleId: expense.vehicleId,
          category: expense.category,
          amount: expenseAmountStr,
        },
        requestId: ctx.requestId,
      });
    }

    if (deps?.onBeforeMaintenanceCreate) {
      await deps.onBeforeMaintenanceCreate();
    }

    const created = await tx.maintenanceRecord.create({
      data: {
        vehicleId: vehicle.id,
        type: input.type.trim(),
        serviceDate,
        odometerKm: input.odometerKm,
        expenseId,
        provider,
        nextServiceKm: input.nextServiceKm ?? null,
        nextServiceDate,
        description,
        createdById: admin.id,
      },
      include: MAINTENANCE_INCLUDE,
    });

    if (input.receiptAttachmentId) {
      await linkPendingAttachmentInTx(
        tx,
        { id: admin.id, role: admin.role },
        input.receiptAttachmentId,
        { parentType: "maintenance", parentId: created.id },
      );
    }

    if (input.odometerKm > vehicle.currentOdometer) {
      await tx.vehicle.update({
        where: { id: vehicle.id },
        data: { currentOdometer: input.odometerKm },
      });
      created.vehicle.currentOdometer = input.odometerKm;
    }

    await applyUpperBoundCL7(tx, vehicle.id, input.odometerKm);

    await audit.record(tx, {
      actorId: admin.id,
      action: "MAINTENANCE_CREATED",
      entityType: "MaintenanceRecord",
      entityId: created.id,
      after: toMaintenanceAuditSnapshot(created, expenseAmountStr),
      requestId: ctx.requestId,
    });

    const refreshed = await tx.maintenanceRecord.findUniqueOrThrow({
      where: { id: created.id },
      include: MAINTENANCE_INCLUDE,
    });
    return serializeMaintenance(refreshed, deps?.now);
  });
}

/**
 * MN-1 / OD-2 / AU-1: Update a maintenance record and its linked Expense in one transaction.
 */
export async function updateMaintenanceRecord(
  prisma: PrismaClient,
  ctx: ServiceContext,
  id: string,
  input: UpdateMaintenanceInput,
  deps?: MaintenanceDeps,
): Promise<SerializedMaintenanceRecord> {
  const admin = requireAdmin(ctx);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.maintenanceRecord.findUnique({
      where: { id },
      include: { expense: true },
    });
    if (!existing || existing.voidedAt !== null) {
      throw new AppError("NOT_FOUND", "Maintenance record not found");
    }

    await tx.$queryRaw`
      SELECT id FROM "Vehicle" WHERE id = ${existing.vehicleId} FOR UPDATE
    `;
    const vehicle = await tx.vehicle.findUniqueOrThrow({
      where: { id: existing.vehicleId },
    });

    const nextServiceDate = input.serviceDate
      ? toUtcDateOnly(input.serviceDate)
      : existing.serviceDate;
    const nextOdometerKm = input.odometerKm ?? existing.odometerKm;

    if (input.odometerKm !== undefined || input.serviceDate !== undefined) {
      const events = (await loadVehicleTimeline(tx, vehicle.id)).filter(
        (e) => !(e.source === "MAINTENANCE" && e.entityId === existing.id),
      );
      const maxRemaining = events.reduce(
        (max, e) => (e.km > max ? e.km : max),
        vehicle.initialOdometer,
      );
      validateTimelineReading({
        readingKm: nextOdometerKm,
        eventAt: nextServiceDate,
        events,
        initialOdometer: vehicle.initialOdometer,
        currentOdometer: maxRemaining,
        isNow: false,
      });
    }

    let nextExpenseId = existing.expenseId;
    if (input.cost !== undefined) {
      if (input.cost === null) {
        if (existing.expenseId) {
          await tx.expense.update({
            where: { id: existing.expenseId },
            data: {
              voidedAt: new Date(),
              voidedById: admin.id,
              voidReason: "Maintenance cost removed",
            },
          });
          nextExpenseId = null;
        }
      } else if (existing.expenseId) {
        await tx.expense.update({
          where: { id: existing.expenseId },
          data: {
            amount: new Prisma.Decimal(input.cost),
            category: input.expenseCategory ?? existing.expense?.category ?? "MAINTENANCE",
            expenseDate: nextServiceDate,
            voidedAt: null,
            voidedById: null,
            voidReason: null,
          },
        });
      } else {
        const createdExpense = await tx.expense.create({
          data: {
            vehicleId: vehicle.id,
            category: input.expenseCategory ?? "MAINTENANCE",
            amount: new Prisma.Decimal(input.cost),
            expenseDate: nextServiceDate,
            addedById: admin.id,
            description: input.description ?? existing.description ?? existing.type,
          },
        });
        nextExpenseId = createdExpense.id;
      }
    }

    const updated = await tx.maintenanceRecord.update({
      where: { id: existing.id },
      data: {
        ...(input.type !== undefined ? { type: input.type.trim() } : {}),
        serviceDate: nextServiceDate,
        odometerKm: nextOdometerKm,
        expenseId: nextExpenseId,
        ...(input.provider !== undefined ? { provider: input.provider?.trim() || null } : {}),
        ...(input.nextServiceKm !== undefined ? { nextServiceKm: input.nextServiceKm } : {}),
        ...(input.nextServiceDate !== undefined
          ? {
              nextServiceDate: input.nextServiceDate
                ? toUtcDateOnly(input.nextServiceDate)
                : null,
            }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim() || null }
          : {}),
      },
      include: MAINTENANCE_INCLUDE,
    });

    const updatedEvents = await loadVehicleTimeline(tx, vehicle.id);
    const highestKm = updatedEvents.reduce(
      (max, e) => (e.km > max ? e.km : max),
      vehicle.initialOdometer,
    );
    if (highestKm !== vehicle.currentOdometer) {
      await tx.vehicle.update({
        where: { id: vehicle.id },
        data: { currentOdometer: highestKm },
      });
      updated.vehicle.currentOdometer = highestKm;
    }

    await applyUpperBoundCL7(tx, vehicle.id, nextOdometerKm);

    await audit.record(tx, {
      actorId: admin.id,
      action: "MAINTENANCE_UPDATED",
      entityType: "MaintenanceRecord",
      entityId: updated.id,
      before: toMaintenanceAuditSnapshot(
        existing,
        existing.expense ? existing.expense.amount.toFixed(2) : null,
      ),
      after: toMaintenanceAuditSnapshot(
        updated,
        updated.expense ? updated.expense.amount.toFixed(2) : null,
      ),
      requestId: ctx.requestId,
    });

    return serializeMaintenance(updated, deps?.now);
  });
}

/**
 * List maintenance records with vehicle & date filters (Admin only).
 */
export async function listMaintenanceRecords(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: ListMaintenanceInput = {},
  deps?: MaintenanceDeps,
): Promise<{
  items: SerializedMaintenanceRecord[];
  meta: { page: number; pageSize: number; total: number };
}> {
  requireAdmin(ctx);
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 25;

  const dateFilter: Prisma.DateTimeFilter = {};
  if (input.from) dateFilter.gte = toUtcDateOnly(input.from);
  if (input.to) dateFilter.lte = toUtcDateOnly(input.to);

  const where: Prisma.MaintenanceRecordWhereInput = {
    voidedAt: null,
    ...(input.vehicleId ? { vehicleId: input.vehicleId } : {}),
    ...(input.from || input.to ? { serviceDate: dateFilter } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.maintenanceRecord.findMany({
      where,
      include: MAINTENANCE_INCLUDE,
      orderBy: [{ serviceDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.maintenanceRecord.count({ where }),
  ]);

  return {
    items: rows.map((r) => serializeMaintenance(r, deps?.now)),
    meta: { page, pageSize, total },
  };
}
