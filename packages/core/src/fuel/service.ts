import {
  Prisma,
  type FuelRecord,
  type PrismaClient,
  type TankType,
} from "@vkm/db";
import { audit } from "../audit";
import { requireAdmin, requireAuth, type ServiceContext } from "../auth";
import { getConfig } from "../config";
import { AppError } from "../errors";
import {
  applyUpperBoundCL7,
  assertVehicleReadingAllowed,
  loadVehicleTimeline,
  validateTimelineReading,
} from "../odometer";

const FUEL_INCLUDE = {
  vehicle: {
    select: {
      id: true,
      registrationNo: true,
      name: true,
    },
  },
  recordedBy: {
    select: {
      id: true,
      name: true,
      loginId: true,
    },
  },
  expense: {
    select: {
      id: true,
      amount: true,
    },
  },
} as const;

export type FuelWithRelations = Prisma.FuelRecordGetPayload<{
  include: typeof FUEL_INCLUDE;
}>;

export interface SerializedFuelRecord {
  id: string;
  vehicleId: string;
  expenseId: string;
  recordedById: string;
  filledAt: string;
  odometerKm: number;
  litres: string;
  pricePerLitre: string;
  totalAmount: string;
  tankType: TankType;
  atReserve: boolean;
  kmOnReserve: number | null;
  notes: string | null;
  voidedAt: string | null;
  voidedById: string | null;
  voidReason: string | null;
  createdAt: string;
  vehicle?: {
    id: string;
    registrationNo: string;
    name: string;
  };
  recordedBy?: {
    id: string;
    name: string;
    loginId: string;
  };
}

export interface FuelClockDeps {
  now?: Date;
  /** Test hook invoked after creating Expense and before creating FuelRecord. */
  onBeforeFuelCreate?: () => Promise<void> | void;
}

export interface CreateFuelInput {
  vehicleId: string;
  odometerKm: number;
  filledAt?: string | undefined;
  litres?: string | undefined;
  pricePerLitre?: string | undefined;
  totalAmount?: string | undefined;
  tankType: TankType;
  atReserve?: boolean | undefined;
  kmOnReserve?: number | null | undefined;
  notes?: string | undefined;
}

export interface UpdateFuelInput {
  odometerKm?: number | undefined;
  filledAt?: string | undefined;
  litres?: string | undefined;
  pricePerLitre?: string | undefined;
  totalAmount?: string | undefined;
  tankType?: TankType | undefined;
  atReserve?: boolean | undefined;
  kmOnReserve?: number | null | undefined;
  notes?: string | null | undefined;
}

export interface VoidFuelInput {
  reason: string;
}

export interface ListFuelInput {
  vehicleId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  includeVoided?: boolean | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

export interface ResolvedFuelQuantities {
  litres: Prisma.Decimal;
  pricePerLitre: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
}

function round2(dec: Prisma.Decimal): Prisma.Decimal {
  return dec.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * FU-2: Accept any two of litres, pricePerLitre, and totalAmount and derive the third,
 * rounded to 2 decimal places using exact Decimal arithmetic.
 */
export function resolveFuelQuantities(input: {
  litres?: string | undefined;
  pricePerLitre?: string | undefined;
  totalAmount?: string | undefined;
}): ResolvedFuelQuantities {
  const hasLitres = input.litres !== undefined;
  const hasPrice = input.pricePerLitre !== undefined;
  const hasTotal = input.totalAmount !== undefined;
  const count = Number(hasLitres) + Number(hasPrice) + Number(hasTotal);

  if (count < 2) {
    throw new AppError(
      "VALIDATION_FAILED",
      "Provide at least two of litres, price per litre, and total amount",
    );
  }

  let litres: Prisma.Decimal;
  let pricePerLitre: Prisma.Decimal;
  let totalAmount: Prisma.Decimal;

  if (hasLitres && hasPrice && !hasTotal) {
    litres = round2(new Prisma.Decimal(input.litres!));
    pricePerLitre = round2(new Prisma.Decimal(input.pricePerLitre!));
    totalAmount = round2(litres.mul(pricePerLitre));
  } else if (hasLitres && hasTotal && !hasPrice) {
    litres = round2(new Prisma.Decimal(input.litres!));
    totalAmount = round2(new Prisma.Decimal(input.totalAmount!));
    if (litres.lte(0)) {
      throw new AppError("VALIDATION_FAILED", "Litres must be greater than zero");
    }
    pricePerLitre = round2(totalAmount.div(litres));
  } else if (hasPrice && hasTotal && !hasLitres) {
    pricePerLitre = round2(new Prisma.Decimal(input.pricePerLitre!));
    totalAmount = round2(new Prisma.Decimal(input.totalAmount!));
    if (pricePerLitre.lte(0)) {
      throw new AppError("VALIDATION_FAILED", "Price per litre must be greater than zero");
    }
    litres = round2(totalAmount.div(pricePerLitre));
  } else {
    litres = round2(new Prisma.Decimal(input.litres!));
    pricePerLitre = round2(new Prisma.Decimal(input.pricePerLitre!));
    totalAmount = round2(new Prisma.Decimal(input.totalAmount!));
  }

  if (litres.lte(0) || pricePerLitre.lte(0) || totalAmount.lte(0)) {
    throw new AppError(
      "VALIDATION_FAILED",
      "Litres, price per litre, and total amount must all be greater than zero",
    );
  }

  return { litres, pricePerLitre, totalAmount };
}

function serializeFuelRecord(record: FuelWithRelations): SerializedFuelRecord {
  return {
    id: record.id,
    vehicleId: record.vehicleId,
    expenseId: record.expenseId,
    recordedById: record.recordedById,
    filledAt: record.filledAt.toISOString(),
    odometerKm: record.odometerKm,
    litres: record.litres.toFixed(2),
    pricePerLitre: record.pricePerLitre.toFixed(2),
    totalAmount: record.expense.amount.toFixed(2),
    tankType: record.tankType,
    atReserve: record.atReserve,
    kmOnReserve: record.kmOnReserve,
    notes: record.notes,
    voidedAt: record.voidedAt ? record.voidedAt.toISOString() : null,
    voidedById: record.voidedById,
    voidReason: record.voidReason,
    createdAt: record.createdAt.toISOString(),
    vehicle: record.vehicle,
    recordedBy: record.recordedBy,
  };
}

function toFuelAuditSnapshot(record: FuelRecord, totalAmount: Prisma.Decimal) {
  return {
    id: record.id,
    vehicleId: record.vehicleId,
    expenseId: record.expenseId,
    recordedById: record.recordedById,
    filledAt: record.filledAt.toISOString(),
    odometerKm: record.odometerKm,
    litres: record.litres.toFixed(2),
    pricePerLitre: record.pricePerLitre.toFixed(2),
    totalAmount: totalAmount.toFixed(2),
    tankType: record.tankType,
    atReserve: record.atReserve,
    kmOnReserve: record.kmOnReserve,
    notes: record.notes,
    voidedAt: record.voidedAt ? record.voidedAt.toISOString() : null,
    voidedById: record.voidedById,
    voidReason: record.voidReason,
  };
}

function toUtcDateOnly(date: Date): Date {
  return new Date(`${date.toISOString().slice(0, 10)}T00:00:00.000Z`);
}

/**
 * Create a FuelRecord and its linked Expense (category FUEL) in one transaction
 * (FU-1, FU-2, OD-2, OD-3, OD-5, CL-7, AU-1, AU-4).
 */
export async function createFuelRecord(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: CreateFuelInput,
  deps?: FuelClockDeps,
): Promise<SerializedFuelRecord> {
  const actor = requireAuth(ctx.user);
  const now = deps?.now ?? new Date();
  const isAdmin = actor.role === "ADMIN";
  // OD-5: Drivers can only enter readings at "now"; admins may back-date
  const filledAt = isAdmin && input.filledAt ? new Date(input.filledAt) : now;
  const isNow = !(isAdmin && input.filledAt !== undefined);

  const quantities = resolveFuelQuantities({
    litres: input.litres,
    pricePerLitre: input.pricePerLitre,
    totalAmount: input.totalAmount,
  });

  const atReserve = input.atReserve ?? false;
  const kmOnReserve = atReserve ? (input.kmOnReserve ?? null) : null;
  const notes = input.notes?.trim() ? input.notes.trim() : null;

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

    // OD-2 / OD-5: Validate reading on the vehicle's odometer timeline (throws AppError on violation)
    await assertVehicleReadingAllowed(tx, vehicle, {
      readingKm: input.odometerKm,
      eventAt: filledAt,
      isNow,
    });

    // FU-2: Amount is stored only on the linked Expense (category FUEL)
    const expense = await tx.expense.create({
      data: {
        vehicleId: vehicle.id,
        category: "FUEL",
        amount: quantities.totalAmount,
        expenseDate: toUtcDateOnly(filledAt),
        addedById: actor.id,
        description: notes,
      },
    });

    if (deps?.onBeforeFuelCreate) {
      await deps.onBeforeFuelCreate();
    }

    const fuel = await tx.fuelRecord.create({
      data: {
        vehicleId: vehicle.id,
        expenseId: expense.id,
        recordedById: actor.id,
        filledAt,
        odometerKm: input.odometerKm,
        litres: quantities.litres,
        pricePerLitre: quantities.pricePerLitre,
        tankType: input.tankType,
        atReserve,
        kmOnReserve,
        notes,
      },
      include: FUEL_INCLUDE,
    });

    // OD-3: Update currentOdometer if this reading is the new highest
    if (input.odometerKm > vehicle.currentOdometer) {
      await tx.vehicle.update({
        where: { id: vehicle.id },
        data: { currentOdometer: input.odometerKm },
      });
    }

    // CL-7: Maintain endKmUpperBound on earlier closed trips
    await applyUpperBoundCL7(tx, vehicle.id, input.odometerKm);

    await audit.record(tx, {
      actorId: actor.id,
      action: "EXPENSE_CREATED",
      entityType: "Expense",
      entityId: expense.id,
      after: {
        id: expense.id,
        vehicleId: expense.vehicleId,
        category: expense.category,
        amount: expense.amount.toFixed(2),
        expenseDate: expense.expenseDate.toISOString().slice(0, 10),
      },
      requestId: ctx.requestId,
    });

    await audit.record(tx, {
      actorId: actor.id,
      action: "FUEL_CREATED",
      entityType: "FuelRecord",
      entityId: fuel.id,
      after: toFuelAuditSnapshot(fuel, expense.amount),
      requestId: ctx.requestId,
    });

    return serializeFuelRecord(fuel);
  }, { maxWait: 15_000, timeout: 30_000 });
}

/**
 * Update a fuel record and its linked Expense (FU-9, OD-2, OD-3, CL-7, AU-1, AU-4).
 * Drivers may edit their own entry within DRIVER_EDIT_WINDOW_HOURS; after that, admin only.
 */
export async function updateFuelRecord(
  prisma: PrismaClient,
  ctx: ServiceContext,
  fuelId: string,
  input: UpdateFuelInput,
  deps?: FuelClockDeps,
): Promise<SerializedFuelRecord> {
  const actor = requireAuth(ctx.user);
  const now = deps?.now ?? new Date();
  const config = getConfig();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.fuelRecord.findUnique({
      where: { id: fuelId },
      include: { expense: true },
    });
    if (!existing) {
      throw new AppError("NOT_FOUND", "Fuel record not found");
    }
    if (existing.voidedAt !== null) {
      throw new AppError("VALIDATION_FAILED", "Voided fuel records cannot be edited");
    }

    // FU-9: Driver edit window check
    if (actor.role !== "ADMIN") {
      if (existing.recordedById !== actor.id) {
        throw new AppError("FORBIDDEN", "You can only edit your own fuel entries");
      }
      const ageHours = (now.getTime() - existing.createdAt.getTime()) / (60 * 60 * 1000);
      if (ageHours > config.DRIVER_EDIT_WINDOW_HOURS) {
        throw new AppError(
          "FORBIDDEN",
          `Fuel entries can only be edited within ${config.DRIVER_EDIT_WINDOW_HOURS} hours`,
        );
      }
    }

    await tx.$queryRaw`
      SELECT id FROM "Vehicle" WHERE id = ${existing.vehicleId} FOR UPDATE
    `;
    const vehicle = await tx.vehicle.findUniqueOrThrow({
      where: { id: existing.vehicleId },
    });

    const nextFilledAt =
      actor.role === "ADMIN" && input.filledAt !== undefined
        ? new Date(input.filledAt)
        : existing.filledAt;
    const nextOdometerKm = input.odometerKm ?? existing.odometerKm;

    if (input.odometerKm !== undefined || (actor.role === "ADMIN" && input.filledAt !== undefined)) {
      const events = (await loadVehicleTimeline(tx, vehicle.id)).filter(
        (e) => !(e.source === "FUEL" && e.entityId === existing.id),
      );
      const maxRemaining = events.reduce(
        (max, e) => (e.km > max ? e.km : max),
        vehicle.initialOdometer,
      );
      validateTimelineReading({
        readingKm: nextOdometerKm,
        eventAt: nextFilledAt,
        events,
        initialOdometer: vehicle.initialOdometer,
        currentOdometer: maxRemaining,
        isNow: false,
      });
    }

    const quantities =
      input.litres !== undefined ||
      input.pricePerLitre !== undefined ||
      input.totalAmount !== undefined
        ? resolveFuelQuantities({
            litres: input.litres ?? existing.litres.toFixed(2),
            pricePerLitre: input.pricePerLitre ?? existing.pricePerLitre.toFixed(2),
            totalAmount: input.totalAmount,
          })
        : {
            litres: existing.litres,
            pricePerLitre: existing.pricePerLitre,
            totalAmount: existing.expense.amount,
          };

    const nextAtReserve = input.atReserve ?? existing.atReserve;
    const nextKmOnReserve = nextAtReserve
      ? (input.kmOnReserve !== undefined ? input.kmOnReserve : existing.kmOnReserve)
      : null;
    const nextNotes =
      input.notes !== undefined
        ? input.notes?.trim()
          ? input.notes.trim()
          : null
        : existing.notes;

    const updatedExpense = await tx.expense.update({
      where: { id: existing.expenseId },
      data: {
        amount: quantities.totalAmount,
        expenseDate: toUtcDateOnly(nextFilledAt),
        description: nextNotes,
      },
    });

    const updatedFuel = await tx.fuelRecord.update({
      where: { id: existing.id },
      data: {
        filledAt: nextFilledAt,
        odometerKm: nextOdometerKm,
        litres: quantities.litres,
        pricePerLitre: quantities.pricePerLitre,
        tankType: input.tankType ?? existing.tankType,
        atReserve: nextAtReserve,
        kmOnReserve: nextKmOnReserve,
        notes: nextNotes,
      },
      include: FUEL_INCLUDE,
    });

    // Recompute currentOdometer from timeline (OD-3)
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
    }

    await applyUpperBoundCL7(tx, vehicle.id, nextOdometerKm);

    await audit.record(tx, {
      actorId: actor.id,
      action: "FUEL_UPDATED",
      entityType: "FuelRecord",
      entityId: updatedFuel.id,
      before: toFuelAuditSnapshot(existing, existing.expense.amount),
      after: toFuelAuditSnapshot(updatedFuel, updatedExpense.amount),
      requestId: ctx.requestId,
    });

    return serializeFuelRecord(updatedFuel);
  });
}

/**
 * Void a fuel record and its linked Expense in one transaction (Admin only; AU-1, AU-4).
 */
export async function voidFuelRecord(
  prisma: PrismaClient,
  ctx: ServiceContext,
  fuelId: string,
  input: VoidFuelInput,
): Promise<SerializedFuelRecord> {
  const admin = requireAdmin(ctx);
  const reason = input.reason.trim();
  if (!reason) {
    throw new AppError("REASON_REQUIRED", "A reason is required to void a fuel record");
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.fuelRecord.findUnique({
      where: { id: fuelId },
      include: { expense: true },
    });
    if (!existing) {
      throw new AppError("NOT_FOUND", "Fuel record not found");
    }
    if (existing.voidedAt !== null) {
      throw new AppError("VALIDATION_FAILED", "Fuel record is already voided");
    }

    await tx.$queryRaw`
      SELECT id FROM "Vehicle" WHERE id = ${existing.vehicleId} FOR UPDATE
    `;
    const vehicle = await tx.vehicle.findUniqueOrThrow({
      where: { id: existing.vehicleId },
    });

    const voidedAt = new Date();

    const voidedExpense = await tx.expense.update({
      where: { id: existing.expenseId },
      data: {
        voidedAt,
        voidedById: admin.id,
        voidReason: reason,
      },
    });

    const voidedFuel = await tx.fuelRecord.update({
      where: { id: existing.id },
      data: {
        voidedAt,
        voidedById: admin.id,
        voidReason: reason,
      },
      include: FUEL_INCLUDE,
    });

    const remainingEvents = await loadVehicleTimeline(tx, vehicle.id);
    const highestKm = remainingEvents.reduce(
      (max, e) => (e.km > max ? e.km : max),
      vehicle.initialOdometer,
    );
    if (highestKm !== vehicle.currentOdometer) {
      await tx.vehicle.update({
        where: { id: vehicle.id },
        data: { currentOdometer: highestKm },
      });
    }

    await audit.record(tx, {
      actorId: admin.id,
      action: "EXPENSE_VOIDED",
      entityType: "Expense",
      entityId: voidedExpense.id,
      before: { amount: existing.expense.amount.toFixed(2), voidedAt: null },
      after: {
        amount: voidedExpense.amount.toFixed(2),
        voidedAt: voidedAt.toISOString(),
        voidReason: reason,
      },
      reason,
      requestId: ctx.requestId,
    });

    await audit.record(tx, {
      actorId: admin.id,
      action: "FUEL_VOIDED",
      entityType: "FuelRecord",
      entityId: voidedFuel.id,
      before: toFuelAuditSnapshot(existing, existing.expense.amount),
      after: toFuelAuditSnapshot(voidedFuel, voidedExpense.amount),
      reason,
      requestId: ctx.requestId,
    });

    return serializeFuelRecord(voidedFuel);
  });
}

/**
 * List fuel records with filters. Drivers see only their own records; admins see all.
 */
export async function listFuelRecords(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: ListFuelInput = {},
): Promise<{
  items: SerializedFuelRecord[];
  meta: { page: number; pageSize: number; total: number };
}> {
  const actor = requireAuth(ctx.user);
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 25;

  const filledAtFilter: Prisma.DateTimeFilter = {};
  if (input.from) {
    filledAtFilter.gte = new Date(`${input.from}T00:00:00.000Z`);
  }
  if (input.to) {
    filledAtFilter.lte = new Date(`${input.to}T23:59:59.999Z`);
  }

  const where: Prisma.FuelRecordWhereInput = {
    ...(actor.role === "DRIVER" ? { recordedById: actor.id } : {}),
    ...(input.vehicleId ? { vehicleId: input.vehicleId } : {}),
    ...(input.from || input.to ? { filledAt: filledAtFilter } : {}),
    ...(input.includeVoided ? {} : { voidedAt: null }),
  };

  const [rows, total] = await Promise.all([
    prisma.fuelRecord.findMany({
      where,
      include: FUEL_INCLUDE,
      orderBy: [{ filledAt: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.fuelRecord.count({ where }),
  ]);

  return {
    items: rows.map(serializeFuelRecord),
    meta: { page, pageSize, total },
  };
}
