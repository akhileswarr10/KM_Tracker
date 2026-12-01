import {
  Prisma,
  type AuditLog,
  type MileageMethod,
  type PrismaClient,
  type Vehicle,
  type VehicleStatus,
} from "@vkm/db";
import { audit } from "../audit";
import { requireAdmin, requireAuth, requireDriver, type ServiceContext } from "../auth";
import { AppError } from "../errors";

export interface ActiveTripSummary {
  tripId: string;
  driverId: string;
  driverName: string;
  startKm: number;
  startedAt: Date;
}

/**
 * Seam for Phase 3 (Trips) to provide live active-trip summaries for vehicles.
 */
export interface VehicleTripSeam {
  getActiveTripSummaryMap(
    tx: Prisma.TransactionClient | PrismaClient,
    vehicleIds: readonly string[],
  ): Promise<Map<string, ActiveTripSummary>>;
  hasActiveTrip(
    tx: Prisma.TransactionClient | PrismaClient,
    vehicleId: string,
  ): Promise<boolean>;
}

export const defaultVehicleTripSeam: VehicleTripSeam = {
  async getActiveTripSummaryMap(tx, vehicleIds) {
    if (vehicleIds.length === 0) {
      return new Map();
    }
    const activeTrips = await tx.trip.findMany({
      where: {
        vehicleId: { in: [...vehicleIds] },
        status: "ACTIVE",
        voidedAt: null,
      },
      include: {
        driver: {
          select: { id: true, name: true },
        },
      },
    });

    const map = new Map<string, ActiveTripSummary>();
    for (const trip of activeTrips) {
      map.set(trip.vehicleId, {
        tripId: trip.id,
        driverId: trip.driverId,
        driverName: trip.driver.name,
        startKm: trip.startKm,
        startedAt: trip.startedAt,
      });
    }
    return map;
  },
  async hasActiveTrip(tx, vehicleId) {
    const count = await tx.trip.count({
      where: { vehicleId, status: "ACTIVE" },
    });
    return count > 0;
  },
};

export interface VehicleWithUse extends Vehicle {
  inUse: boolean;
  activeTripSummary: ActiveTripSummary | null;
}

export interface VehicleDetail extends VehicleWithUse {
  history: AuditLog[];
}

export interface CreateVehicleServiceInput {
  registrationNo: string;
  name: string;
  brand: string;
  model: string;
  type: string;
  fuelType: string;
  initialOdometer: number;
  insuranceExpiry?: Date | null | undefined;
  pucExpiry?: Date | null | undefined;
  mileageMethod?: MileageMethod | undefined;
  requireOdometerPhoto?: boolean | undefined;
}

export interface UpdateVehicleServiceInput {
  registrationNo?: string | undefined;
  name?: string | undefined;
  brand?: string | undefined;
  model?: string | undefined;
  type?: string | undefined;
  fuelType?: string | undefined;
  insuranceExpiry?: Date | null | undefined;
  pucExpiry?: Date | null | undefined;
  mileageMethod?: MileageMethod | undefined;
  requireOdometerPhoto?: boolean | undefined;
}

export interface ListVehiclesServiceInput {
  status?: VehicleStatus | undefined;
  q?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
  sortBy?:
    | "name"
    | "registrationNo"
    | "currentOdometer"
    | "insuranceExpiry"
    | "pucExpiry"
    | "createdAt"
    | undefined;
  sortDir?: "asc" | "desc" | undefined;
}

function normalizeRegNo(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

function toAuditSnapshot(vehicle: Vehicle): Prisma.InputJsonValue {
  return {
    id: vehicle.id,
    registrationNo: vehicle.registrationNo,
    name: vehicle.name,
    brand: vehicle.brand,
    model: vehicle.model,
    type: vehicle.type,
    fuelType: vehicle.fuelType,
    initialOdometer: vehicle.initialOdometer,
    currentOdometer: vehicle.currentOdometer,
    insuranceExpiry: vehicle.insuranceExpiry ? vehicle.insuranceExpiry.toISOString() : null,
    pucExpiry: vehicle.pucExpiry ? vehicle.pucExpiry.toISOString() : null,
    status: vehicle.status,
    mileageMethod: vehicle.mileageMethod,
    requireOdometerPhoto: vehicle.requireOdometerPhoto,
  };
}

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/**
 * Create a new vehicle (ADMIN only).
 * Starts with currentOdometer = initialOdometer and writes an AU-1 VEHICLE_CREATED audit row.
 */
export async function createVehicle(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: CreateVehicleServiceInput,
): Promise<Vehicle> {
  requireAdmin(ctx);

  const registrationNo = normalizeRegNo(input.registrationNo);
  if (registrationNo.length === 0) {
    throw new AppError("VALIDATION_FAILED", "Registration number is required", {
      field: "registrationNo",
    });
  }
  if (!Number.isInteger(input.initialOdometer) || input.initialOdometer < 0) {
    throw new AppError("VALIDATION_FAILED", "Odometer reading must be a non-negative integer", {
      field: "initialOdometer",
    });
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.vehicle.create({
        data: {
          registrationNo,
          name: input.name.trim(),
          brand: input.brand.trim(),
          model: input.model.trim(),
          type: input.type.trim(),
          fuelType: input.fuelType.trim(),
          initialOdometer: input.initialOdometer,
          currentOdometer: input.initialOdometer,
          insuranceExpiry: input.insuranceExpiry ?? null,
          pucExpiry: input.pucExpiry ?? null,
          status: "ACTIVE",
          mileageMethod: input.mileageMethod ?? "AUTO",
          requireOdometerPhoto: input.requireOdometerPhoto ?? false,
        },
      });

      await audit.record(tx, {
        actorId: ctx.user.id,
        action: "VEHICLE_CREATED",
        entityType: "Vehicle",
        entityId: created.id,
        after: toAuditSnapshot(created),
        requestId: ctx.requestId,
      });

      return created;
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new AppError(
        "VALIDATION_FAILED",
        "A vehicle with this registration number already exists",
        { field: "registrationNo" },
      );
    }
    throw err;
  }
}

/**
 * Update vehicle details (ADMIN only). Audits before and after snapshots (AU-1, AU-2).
 */
export async function updateVehicle(
  prisma: PrismaClient,
  ctx: ServiceContext,
  vehicleId: string,
  input: UpdateVehicleServiceInput,
): Promise<Vehicle> {
  requireAdmin(ctx);

  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.vehicle.findUnique({ where: { id: vehicleId } });
      if (!existing) {
        throw new AppError("NOT_FOUND", "Vehicle not found");
      }

      const data: Prisma.VehicleUpdateInput = {};
      if (input.registrationNo !== undefined) {
        const normalized = normalizeRegNo(input.registrationNo);
        if (normalized.length === 0) {
          throw new AppError("VALIDATION_FAILED", "Registration number is required", {
            field: "registrationNo",
          });
        }
        data.registrationNo = normalized;
      }
      if (input.name !== undefined) data.name = input.name.trim();
      if (input.brand !== undefined) data.brand = input.brand.trim();
      if (input.model !== undefined) data.model = input.model.trim();
      if (input.type !== undefined) data.type = input.type.trim();
      if (input.fuelType !== undefined) data.fuelType = input.fuelType.trim();
      if (input.insuranceExpiry !== undefined) data.insuranceExpiry = input.insuranceExpiry;
      if (input.pucExpiry !== undefined) data.pucExpiry = input.pucExpiry;
      if (input.mileageMethod !== undefined) data.mileageMethod = input.mileageMethod;
      if (input.requireOdometerPhoto !== undefined) {
        data.requireOdometerPhoto = input.requireOdometerPhoto;
      }

      const updated = await tx.vehicle.update({
        where: { id: vehicleId },
        data,
      });

      await audit.record(tx, {
        actorId: ctx.user.id,
        action: "VEHICLE_UPDATED",
        entityType: "Vehicle",
        entityId: updated.id,
        before: toAuditSnapshot(existing),
        after: toAuditSnapshot(updated),
        requestId: ctx.requestId,
      });

      return updated;
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new AppError(
        "VALIDATION_FAILED",
        "A vehicle with this registration number already exists",
        { field: "registrationNo" },
      );
    }
    throw err;
  }
}

/**
 * Deactivate a vehicle (ADMIN only). Refuses if the vehicle has an ACTIVE trip.
 */
export async function deactivateVehicle(
  prisma: PrismaClient,
  ctx: ServiceContext,
  vehicleId: string,
  seam: VehicleTripSeam = defaultVehicleTripSeam,
): Promise<Vehicle> {
  requireAdmin(ctx);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.vehicle.findUnique({ where: { id: vehicleId } });
    if (!existing) {
      throw new AppError("NOT_FOUND", "Vehicle not found");
    }

    if (await seam.hasActiveTrip(tx, vehicleId)) {
      throw new AppError("VEHICLE_BUSY", "Cannot deactivate a vehicle while it has an active trip");
    }

    const updated = await tx.vehicle.update({
      where: { id: vehicleId },
      data: { status: "INACTIVE" },
    });

    await audit.record(tx, {
      actorId: ctx.user.id,
      action: "VEHICLE_DEACTIVATED",
      entityType: "Vehicle",
      entityId: updated.id,
      before: toAuditSnapshot(existing),
      after: toAuditSnapshot(updated),
      requestId: ctx.requestId,
    });

    return updated;
  });
}

/**
 * OD-1 / AU-1: Admin-only manual odometer correction on a vehicle with required reason.
 */
export async function correctVehicleOdometer(
  prisma: PrismaClient,
  ctx: ServiceContext,
  vehicleId: string,
  input: { odometerKm: number; reason: string },
): Promise<Vehicle> {
  requireAdmin(ctx);

  const reason = input.reason.trim();
  if (!reason) {
    throw new AppError("VALIDATION_FAILED", "Reason is required to correct odometer", {
      field: "reason",
    });
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.vehicle.findUnique({ where: { id: vehicleId } });
    if (!existing) {
      throw new AppError("NOT_FOUND", "Vehicle not found");
    }

    if (input.odometerKm < existing.initialOdometer) {
      throw new AppError(
        "ODOMETER_TOO_LOW",
        `Reading cannot be lower than initial odometer (${existing.initialOdometer} km)`,
        { field: "odometerKm", minKm: existing.initialOdometer },
      );
    }

    const updated = await tx.vehicle.update({
      where: { id: vehicleId },
      data: { currentOdometer: input.odometerKm },
    });

    await audit.record(tx, {
      actorId: ctx.user.id,
      action: "ODOMETER_CORRECTED",
      entityType: "Vehicle",
      entityId: updated.id,
      before: { currentOdometer: existing.currentOdometer },
      after: { currentOdometer: updated.currentOdometer },
      reason,
      requestId: ctx.requestId,
    });

    return updated;
  });
}

/**
 * List vehicles with server-side filters, sorting, and pagination.
 */
export async function listVehicles(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: ListVehiclesServiceInput = {},
  seam: VehicleTripSeam = defaultVehicleTripSeam,
): Promise<{
  items: VehicleWithUse[];
  meta: { page: number; pageSize: number; total: number };
}> {
  requireAuth(ctx.user);

  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 20;
  const sortBy = input.sortBy ?? "createdAt";
  const sortDir = input.sortDir ?? "desc";

  const where: Prisma.VehicleWhereInput = {};
  if (input.status !== undefined) {
    where.status = input.status;
  }
  if (input.q !== undefined && input.q.trim() !== "") {
    const term = input.q.trim();
    where.OR = [
      { registrationNo: { contains: term, mode: "insensitive" } },
      { name: { contains: term, mode: "insensitive" } },
      { brand: { contains: term, mode: "insensitive" } },
      { model: { contains: term, mode: "insensitive" } },
    ];
  }

  const [total, vehicles] = await Promise.all([
    prisma.vehicle.count({ where }),
    prisma.vehicle.findMany({
      where,
      orderBy: { [sortBy]: sortDir },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const activeMap = await seam.getActiveTripSummaryMap(
    prisma,
    vehicles.map((v) => v.id),
  );

  const items: VehicleWithUse[] = vehicles.map((v) => {
    const activeTripSummary = activeMap.get(v.id) ?? null;
    return {
      ...v,
      inUse: activeTripSummary !== null,
      activeTripSummary,
    };
  });

  return {
    items,
    meta: { page, pageSize, total },
  };
}

/**
 * Get a single vehicle with active-trip summary and its audit history ledger.
 */
export async function getVehicle(
  prisma: PrismaClient,
  ctx: ServiceContext,
  vehicleId: string,
  seam: VehicleTripSeam = defaultVehicleTripSeam,
): Promise<VehicleDetail> {
  requireAuth(ctx.user);

  const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
  if (!vehicle) {
    throw new AppError("NOT_FOUND", "Vehicle not found");
  }

  const [activeMap, history] = await Promise.all([
    seam.getActiveTripSummaryMap(prisma, [vehicle.id]),
    prisma.auditLog.findMany({
      where: { entityType: "Vehicle", entityId: vehicle.id },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const activeTripSummary = activeMap.get(vehicle.id) ?? null;

  return {
    ...vehicle,
    inUse: activeTripSummary !== null,
    activeTripSummary,
    history,
  };
}

/**
 * List ACTIVE vehicles for drivers (Phase 3 will enrich openTrip for CL-5).
 */
export async function listAvailableVehicles(
  prisma: PrismaClient,
  ctx: ServiceContext,
  seam: VehicleTripSeam = defaultVehicleTripSeam,
): Promise<Array<VehicleWithUse & { openTrip: ActiveTripSummary | null }>> {
  requireDriver(ctx);

  const vehicles = await prisma.vehicle.findMany({
    where: { status: "ACTIVE" },
    orderBy: { name: "asc" },
  });

  const activeMap = await seam.getActiveTripSummaryMap(
    prisma,
    vehicles.map((v) => v.id),
  );

  return vehicles.map((v) => {
    const activeTripSummary = activeMap.get(v.id) ?? null;
    return {
      ...v,
      inUse: activeTripSummary !== null,
      activeTripSummary,
      openTrip: activeTripSummary,
    };
  });
}
