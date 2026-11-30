import { Prisma, type PrismaClient, type ReviewReason, type ReviewStatus, type Trip } from "@vkm/db";
import { audit } from "../audit";
import { requireAuth, type ServiceContext } from "../auth";
import { getConfig } from "../config";
import { AppError } from "../errors";
import { assertVehicleReadingAllowed } from "../odometer";

export interface StartTripInput {
  vehicleId: string;
  startKm: number;
  destination?: string | undefined;
}

export interface EndTripInput {
  endKm: number;
}

export interface TripClockDeps {
  now?: Date;
}

export interface ListTripsServiceInput {
  vehicleId?: string | undefined;
  driverId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  status?: "ACTIVE" | "CLOSED" | undefined;
  reviewStatus?: "NONE" | "PENDING" | "RESOLVED" | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
  sort?: "startedAt_desc" | "startedAt_asc" | undefined;
}

export interface TripWithRelations extends Trip {
  vehicle: {
    id: string;
    registrationNo: string;
    name: string;
    currentOdometer: number;
  };
  driver: {
    id: string;
    name: string;
    loginId: string;
  };
}

/**
 * CL-7: When any later reading for the vehicle is stored, every closed trip of that vehicle
 * with a null endKmUpperBound and startKm <= readingKm gets endKmUpperBound = readingKm.
 */
export async function applyUpperBoundCL7(
  tx: Prisma.TransactionClient,
  vehicleId: string,
  readingKm: number,
): Promise<void> {
  await tx.trip.updateMany({
    where: {
      vehicleId,
      status: "CLOSED",
      voidedAt: null,
      endKmUpperBound: null,
      startKm: { lte: readingKm },
    },
    data: {
      endKmUpperBound: readingKm,
    },
  });
}

function mapTripUniqueViolation(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
    const target = JSON.stringify(err.meta?.["target"] ?? "").toLowerCase();
    const message = err.message.toLowerCase();
    if (target.includes("driver") || message.includes("trips_one_active_per_driver")) {
      throw new AppError("DRIVER_HAS_ACTIVE_TRIP", "You already have an active trip");
    }
    throw new AppError("VEHICLE_BUSY", "This vehicle already has an active trip");
  }
  throw err;
}

function toTripAuditSnapshot(trip: Trip): Prisma.InputJsonValue {
  return {
    id: trip.id,
    vehicleId: trip.vehicleId,
    driverId: trip.driverId,
    startKm: trip.startKm,
    endKm: trip.endKm,
    distanceKm: trip.distanceKm,
    startedAt: trip.startedAt.toISOString(),
    endedAt: trip.endedAt ? trip.endedAt.toISOString() : null,
    status: trip.status,
    closureType: trip.closureType,
    endKmSource: trip.endKmSource,
    isVerified: trip.isVerified,
    reviewStatus: trip.reviewStatus,
    reviewReason: trip.reviewReason,
    destination: trip.destination,
  };
}

/**
 * Start a live trip (TR-1 to TR-5, TR-9, OD-2, OD-3, CL-7, AU-1).
 * Locks the vehicle row first, validates preconditions, creates the ACTIVE trip,
 * updates vehicle.currentOdometer, applies CL-7, and records TRIP_STARTED audit.
 */
export async function startTrip(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: StartTripInput,
  deps: TripClockDeps = {},
): Promise<Trip> {
  requireAuth(ctx.user);

  // TR-5: Server time is authoritative; clients never send startedAt.
  const startedAt = deps.now ?? new Date();

  try {
    return await prisma.$transaction(
      async (tx) => {
        // TR-9: Lock the vehicle row first inside the transaction
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Vehicle" WHERE id = ${input.vehicleId} FOR UPDATE
        `;
        if (locked.length === 0) {
          throw new AppError("NOT_FOUND", "Vehicle not found");
        }

        // Lock the driver row so parallel startTrip calls for the same driver serialize cleanly
        await tx.$queryRaw`
          SELECT id FROM "User" WHERE id = ${ctx.user.id} FOR UPDATE
        `;

      const vehicle = await tx.vehicle.findUnique({ where: { id: input.vehicleId } });
      if (!vehicle) {
        throw new AppError("NOT_FOUND", "Vehicle not found");
      }

      // TR-3: vehicle must be ACTIVE
      if (vehicle.status !== "ACTIVE") {
        throw new AppError("VEHICLE_INACTIVE", "This vehicle is inactive");
      }

      // TR-2 / TR-3: no ACTIVE trip on the vehicle (CL-5 next-driver flow is Phase 4.2)
      const activeVehicleTrip = await tx.trip.findFirst({
        where: { vehicleId: vehicle.id, status: "ACTIVE" },
        select: { id: true },
      });
      if (activeVehicleTrip) {
        throw new AppError("VEHICLE_BUSY", "This vehicle already has an active trip");
      }

      // TR-2 / TR-3: driver has no ACTIVE trip
      const activeDriverTrip = await tx.trip.findFirst({
        where: { driverId: ctx.user.id, status: "ACTIVE" },
        select: { id: true },
      });
      if (activeDriverTrip) {
        throw new AppError("DRIVER_HAS_ACTIVE_TRIP", "You already have an active trip");
      }

      // OD-2 / OD-3: startKm satisfies timeline at "now"
      const timelineCheck = await assertVehicleReadingAllowed(tx, vehicle, {
        readingKm: input.startKm,
        eventAt: startedAt,
        isNow: true,
      });

      // TR-1: create ACTIVE trip
      const trip = await tx.trip.create({
        data: {
          vehicleId: vehicle.id,
          driverId: ctx.user.id,
          startKm: input.startKm,
          startedAt,
          status: "ACTIVE",
          isVerified: false,
          reviewStatus: "NONE",
          destination: input.destination?.trim() || null,
        },
      });

      // OD-3: update vehicle.currentOdometer in the same transaction
      if (timelineCheck.nextCurrentOdometer !== vehicle.currentOdometer) {
        await tx.vehicle.update({
          where: { id: vehicle.id },
          data: { currentOdometer: timelineCheck.nextCurrentOdometer },
        });
      }

      // CL-7: cap any earlier unresolved closed trips on this vehicle
      await applyUpperBoundCL7(tx, vehicle.id, input.startKm);

      // AU-1 / AU-4: record audit row in the same transaction
      await audit.record(tx, {
        actorId: ctx.user.id,
        action: "TRIP_STARTED",
        entityType: "Trip",
        entityId: trip.id,
        after: toTripAuditSnapshot(trip),
        requestId: ctx.requestId,
      });

        return trip;
      },
      { maxWait: 30_000, timeout: 45_000 },
    );
  } catch (err) {
    mapTripUniqueViolation(err);
  }
}

/**
 * End an active trip live (CL-1, TR-4, TR-5, TR-6, TR-9, OD-2, OD-3, AU-1).
 * Rejects stale trips (> STALE_TRIP_HOURS) so callers use the late-close path.
 */
export async function endTrip(
  prisma: PrismaClient,
  ctx: ServiceContext,
  tripId: string,
  input: EndTripInput,
  deps: TripClockDeps = {},
): Promise<Trip> {
  requireAuth(ctx.user);

  // TR-5: Server time is authoritative; clients never send endedAt.
  const endedAt = deps.now ?? new Date();
  const config = getConfig();

  return prisma.$transaction(
    async (tx) => {
    const initialTrip = await tx.trip.findUnique({ where: { id: tripId } });
    if (!initialTrip || initialTrip.voidedAt !== null) {
      throw new AppError("NOT_FOUND", "Trip not found");
    }

    // TR-9: Lock the vehicle row first inside the transaction
    await tx.$queryRaw`
      SELECT id FROM "Vehicle" WHERE id = ${initialTrip.vehicleId} FOR UPDATE
    `;

    const [trip, vehicle] = await Promise.all([
      tx.trip.findUnique({ where: { id: tripId } }),
      tx.vehicle.findUnique({ where: { id: initialTrip.vehicleId } }),
    ]);

    if (!trip || trip.voidedAt !== null || !vehicle) {
      throw new AppError("NOT_FOUND", "Trip not found");
    }

    // TR-4: Live end is only by the trip's driver
    if (trip.driverId !== ctx.user.id) {
      throw new AppError("FORBIDDEN", "Only the driver who started this trip can end it");
    }

    if (trip.status !== "ACTIVE") {
      throw new AppError("TRIP_NOT_ACTIVE", "This trip is already closed");
    }

    // CL-2: Stale trip (> STALE_TRIP_HOURS) must use the late-close path
    const ageHours = (endedAt.getTime() - trip.startedAt.getTime()) / (60 * 60 * 1000);
    if (ageHours > config.STALE_TRIP_HOURS) {
      throw new AppError(
        "VALIDATION_FAILED",
        `Trip has been open for more than ${config.STALE_TRIP_HOURS} hours; use late closure`,
        {
          reason: "STALE_TRIP_USE_LATE_CLOSE",
          staleHours: config.STALE_TRIP_HOURS,
        },
      );
    }

    // TR-4: endKm >= startKm and OD-2 timeline check
    if (!Number.isInteger(input.endKm) || input.endKm < trip.startKm) {
      throw new AppError(
        "ODOMETER_TOO_LOW",
        `End reading (${input.endKm} km) cannot be lower than start reading (${trip.startKm} km)`,
        { minAllowedKm: trip.startKm },
      );
    }

    const timelineCheck = await assertVehicleReadingAllowed(tx, vehicle, {
      readingKm: input.endKm,
      eventAt: endedAt,
      isNow: true,
    });

    const distanceKm = input.endKm - trip.startKm;

    // TR-6: Flag zero distance or large distance (> ANOMALY_TRIP_KM)
    let reviewStatus: ReviewStatus = "NONE";
    let reviewReason: ReviewReason | null = null;
    if (distanceKm === 0) {
      reviewStatus = "PENDING";
      reviewReason = "ZERO_DISTANCE";
    } else if (distanceKm > config.ANOMALY_TRIP_KM) {
      reviewStatus = "PENDING";
      reviewReason = "LARGE_DISTANCE";
    }

    // CL-1: Live close sets DRIVER_LIVE, isVerified = true
    const closed = await tx.trip.update({
      where: { id: trip.id },
      data: {
        status: "CLOSED",
        endKm: input.endKm,
        distanceKm,
        endedAt,
        closedById: ctx.user.id,
        closureType: "DRIVER_LIVE",
        endKmSource: "DRIVER_LIVE",
        isVerified: true,
        reviewStatus,
        reviewReason,
      },
    });

    // OD-3: update vehicle.currentOdometer in the same transaction
    if (timelineCheck.nextCurrentOdometer !== vehicle.currentOdometer) {
      await tx.vehicle.update({
        where: { id: vehicle.id },
        data: { currentOdometer: timelineCheck.nextCurrentOdometer },
      });
    }

    // AU-1 / AU-4: record audit row in the same transaction
    await audit.record(tx, {
      actorId: ctx.user.id,
      action: "TRIP_CLOSED",
      entityType: "Trip",
      entityId: closed.id,
      before: toTripAuditSnapshot(trip),
      after: toTripAuditSnapshot(closed),
      reason: "DRIVER_LIVE",
      requestId: ctx.requestId,
    });

      return closed;
    },
    { maxWait: 20_000, timeout: 30_000 },
  );
}

const TRIP_RELATIONS_INCLUDE = {
  vehicle: {
    select: {
      id: true,
      registrationNo: true,
      name: true,
      currentOdometer: true,
    },
  },
  driver: {
    select: {
      id: true,
      name: true,
      loginId: true,
    },
  },
} as const;

/**
 * Get the caller's currently ACTIVE trip, or null if none exists.
 */
export async function getActiveTrip(
  prisma: PrismaClient,
  ctx: ServiceContext,
): Promise<TripWithRelations | null> {
  requireAuth(ctx.user);

  return prisma.trip.findFirst({
    where: {
      driverId: ctx.user.id,
      status: "ACTIVE",
      voidedAt: null,
    },
    include: TRIP_RELATIONS_INCLUDE,
  });
}

/**
 * List trips with server-side pagination and filters.
 * Drivers only see their own trips; admins see all.
 */
export async function listTrips(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: ListTripsServiceInput = {},
): Promise<{
  items: TripWithRelations[];
  meta: { page: number; pageSize: number; total: number };
}> {
  requireAuth(ctx.user);

  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 20;
  const sortOrder = input.sort === "startedAt_asc" ? "asc" : "desc";

  const where: Prisma.TripWhereInput = {
    voidedAt: null,
  };

  if (ctx.user.role === "DRIVER") {
    where.driverId = ctx.user.id;
  } else if (input.driverId !== undefined) {
    where.driverId = input.driverId;
  }

  if (input.vehicleId !== undefined) {
    where.vehicleId = input.vehicleId;
  }
  if (input.status !== undefined) {
    where.status = input.status;
  }
  if (input.reviewStatus !== undefined) {
    where.reviewStatus = input.reviewStatus;
  }
  if (input.from !== undefined || input.to !== undefined) {
    where.startedAt = {
      ...(input.from !== undefined ? { gte: new Date(input.from) } : {}),
      ...(input.to !== undefined ? { lte: new Date(input.to) } : {}),
    };
  }

  const [total, items] = await Promise.all([
    prisma.trip.count({ where }),
    prisma.trip.findMany({
      where,
      include: TRIP_RELATIONS_INCLUDE,
      orderBy: { startedAt: sortOrder },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items,
    meta: { page, pageSize, total },
  };
}

/**
 * Get a single trip by ID. Drivers can only view their own trips.
 */
export async function getTripById(
  prisma: PrismaClient,
  ctx: ServiceContext,
  tripId: string,
): Promise<TripWithRelations> {
  requireAuth(ctx.user);

  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: TRIP_RELATIONS_INCLUDE,
  });

  if (!trip || trip.voidedAt !== null) {
    throw new AppError("NOT_FOUND", "Trip not found");
  }

  if (ctx.user.role === "DRIVER" && trip.driverId !== ctx.user.id) {
    throw new AppError("FORBIDDEN", "You do not have permission to view this trip");
  }

  return trip;
}
