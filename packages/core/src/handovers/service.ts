import {
  type FuelLevel,
  type HandoverCondition,
  type Prisma,
  type PrismaClient,
} from "@vkm/db";
import { linkPendingAttachmentInTx } from "../attachments";
import { audit } from "../audit";
import { requireAdmin, type ServiceContext } from "../auth";
import { AppError } from "../errors";
import { applyUpperBoundCL7, assertVehicleReadingAllowed } from "../odometer";

const HANDOVER_INCLUDE = {
  vehicle: {
    select: { id: true, registrationNo: true, name: true },
  },
  fromDriver: {
    select: { id: true, name: true, loginId: true },
  },
  toDriver: {
    select: { id: true, name: true, loginId: true },
  },
  attachments: {
    select: { id: true, kind: true, mime: true },
  },
} as const;

export type HandoverWithRelations = Prisma.HandoverRecordGetPayload<{
  include: typeof HANDOVER_INCLUDE;
}>;

export interface SerializedHandoverRecord {
  id: string;
  vehicleId: string;
  fromDriverId: string | null;
  toDriverId: string;
  closedTripId: string | null;
  openedTripId: string | null;
  handoverAt: string;
  odometerKm: number;
  fuelLevel: FuelLevel | null;
  condition: HandoverCondition;
  notes: string | null;
  createdAt: string;
  vehicle: { id: string; registrationNo: string; name: string };
  fromDriver: { id: string; name: string; loginId: string } | null;
  toDriver: { id: string; name: string; loginId: string };
  attachments: Array<{ id: string; kind: string; mime: string }>;
}

export interface CreateHandoverInput {
  vehicleId: string;
  fromDriverId?: string | null | undefined;
  toDriverId: string;
  odometerKm: number;
  handoverAt?: string | undefined;
  fuelLevel?: FuelLevel | undefined;
  condition: HandoverCondition;
  notes?: string | undefined;
  conditionPhotoId?: string | undefined;
}

export interface ListHandoversInput {
  vehicleId?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

function serializeHandover(h: HandoverWithRelations): SerializedHandoverRecord {
  return {
    id: h.id,
    vehicleId: h.vehicleId,
    fromDriverId: h.fromDriverId,
    toDriverId: h.toDriverId,
    closedTripId: h.closedTripId,
    openedTripId: h.openedTripId,
    handoverAt: h.handoverAt.toISOString(),
    odometerKm: h.odometerKm,
    fuelLevel: h.fuelLevel,
    condition: h.condition,
    notes: h.notes,
    createdAt: h.createdAt.toISOString(),
    vehicle: h.vehicle,
    fromDriver: h.fromDriver,
    toDriver: h.toDriver,
    attachments: h.attachments,
  };
}

/**
 * HO-1 / OD-2 / OD-3 / CL-7 / AU-1: Create a manual HandoverRecord (Admin only).
 */
export async function createManualHandover(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: CreateHandoverInput,
): Promise<SerializedHandoverRecord> {
  const admin = requireAdmin(ctx);
  const handoverAt = input.handoverAt ? new Date(input.handoverAt) : new Date();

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

    await assertVehicleReadingAllowed(tx, vehicle, {
      readingKm: input.odometerKm,
      eventAt: handoverAt,
      isNow: input.handoverAt === undefined,
    });

    const created = await tx.handoverRecord.create({
      data: {
        vehicleId: vehicle.id,
        fromDriverId: input.fromDriverId ?? null,
        toDriverId: input.toDriverId,
        handoverAt,
        odometerKm: input.odometerKm,
        fuelLevel: input.fuelLevel ?? null,
        condition: input.condition,
        notes: input.notes?.trim() || null,
      },
      include: HANDOVER_INCLUDE,
    });

    if (input.conditionPhotoId) {
      await linkPendingAttachmentInTx(
        tx,
        { id: admin.id, role: admin.role },
        input.conditionPhotoId,
        { parentType: "handover", parentId: created.id },
      );
    }

    if (input.odometerKm > vehicle.currentOdometer) {
      await tx.vehicle.update({
        where: { id: vehicle.id },
        data: { currentOdometer: input.odometerKm },
      });
    }

    await applyUpperBoundCL7(tx, vehicle.id, input.odometerKm);

    await audit.record(tx, {
      actorId: admin.id,
      action: "HANDOVER_CREATED",
      entityType: "HandoverRecord",
      entityId: created.id,
      after: {
        id: created.id,
        vehicleId: created.vehicleId,
        fromDriverId: created.fromDriverId,
        toDriverId: created.toDriverId,
        odometerKm: created.odometerKm,
        condition: created.condition,
      },
      requestId: ctx.requestId,
    });

      const refreshed = await tx.handoverRecord.findUniqueOrThrow({
        where: { id: created.id },
        include: HANDOVER_INCLUDE,
      });
      return serializeHandover(refreshed);
    },
    { maxWait: 15_000, timeout: 30_000 },
  );
}

/**
 * List HandoverRecords (both CL-5 automatic and manual) for Admin review.
 */
export async function listHandoverRecords(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: ListHandoversInput = {},
): Promise<{
  items: SerializedHandoverRecord[];
  meta: { page: number; pageSize: number; total: number };
}> {
  requireAdmin(ctx);
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 25;

  const where: Prisma.HandoverRecordWhereInput = {
    ...(input.vehicleId ? { vehicleId: input.vehicleId } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.handoverRecord.findMany({
      where,
      include: HANDOVER_INCLUDE,
      orderBy: [{ handoverAt: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.handoverRecord.count({ where }),
  ]);

  return {
    items: rows.map(serializeHandover),
    meta: { page, pageSize, total },
  };
}
