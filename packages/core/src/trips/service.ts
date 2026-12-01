import {
  Prisma,
  type ClosureType,
  type EndKmSource,
  type HandoverCondition,
  type PrismaClient,
  type ReviewReason,
  type ReviewStatus,
  type Trip,
} from "@vkm/db";
import { audit } from "../audit";
import { linkPendingAttachmentInTx } from "../attachments";
import { requireAdmin, requireAuth, type ServiceContext } from "../auth";
import { getConfig } from "../config";
import { AppError } from "../errors";
import { parseDateRangeEndUtc, parseDateRangeStartUtc } from "../timezone";
import {
  applyUpperBoundCL7,
  assertVehicleReadingAllowed,
  loadVehicleTimeline,
  type TimelineEvent,
} from "../odometer";

export interface StartTripInput {
  vehicleId: string;
  startKm: number;
  destination?: string | undefined;
  odometerPhotoId?: string | undefined;
  confirmCloseOpenTripId?: string | undefined;
  handoverCondition?: HandoverCondition | undefined;
  handoverNotes?: string | undefined;
}

export interface EndTripInput {
  endKm: number;
  odometerPhotoId?: string | undefined;
}

export interface TripClockDeps {
  now?: Date;
  /** Test hook invoked inside startTrip transaction after closing open trip & creating new trip. */
  onBeforeHandoverCreate?: () => Promise<void> | void;
}

export interface AdminCloseTripInput {
  endKm: number;
  kind: "ESTIMATE" | "CONFIRMED";
  reason: string;
  overrideBound?: boolean | undefined;
}

export interface ResolveTripReviewInput {
  endKm?: number | null | undefined;
  note: string;
  overrideBound?: boolean | undefined;
  acknowledgeUnresolved?: boolean | undefined;
}

export interface BulkConfirmReviewsInput {
  tripIds?: readonly string[] | undefined;
  note?: string | undefined;
}

export interface ReviewQueueItem extends TripWithRelations {
  boundSource: {
    source: TimelineEvent["source"];
    at: Date;
    km: number;
  } | null;
  nearbyReadings: TimelineEvent[];
  bulkEligible: boolean;
}

export interface ReviewQueueResult {
  items: ReviewQueueItem[];
  bulkSummary: {
    count: number;
    totalKm: number;
    tripIds: string[];
  };
}

export interface CorrectTripInput {
  startKm?: number | undefined;
  endKm?: number | null | undefined;
  destination?: string | null | undefined;
  reason: string;
}

export interface VoidTripInput {
  reason: string;
}

export interface TripBucketsSummary {
  verifiedKm: number;
  unverifiedKm: number;
  unresolvedCount: number;
  unresolvedUpperBoundKm: number;
  unresolvedTripsWithNoBound: number;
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
  sort?: "startedAt_desc" | "startedAt_asc" | "distanceKm_desc" | "distanceKm_asc" | undefined;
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
  closedBy?: {
    id: string;
    name: string;
    loginId: string;
  } | null;
  reviewedBy?: {
    id: string;
    name: string;
    loginId: string;
  } | null;
  attachments?: Array<{
    id: string;
    kind: string;
    mime: string;
  }>;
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

      // TR-2 / TR-3: driver has no ACTIVE trip
      const activeDriverTrip = await tx.trip.findFirst({
        where: { driverId: ctx.user.id, status: "ACTIVE" },
        select: { id: true },
      });
      if (activeDriverTrip) {
        throw new AppError("DRIVER_HAS_ACTIVE_TRIP", "You already have an active trip");
      }

      // TR-2 / TR-3 / CL-5: check if vehicle has an ACTIVE trip
      const activeVehicleTrip = await tx.trip.findFirst({
        where: { vehicleId: vehicle.id, status: "ACTIVE" },
        include: {
          driver: { select: { id: true, name: true } },
        },
      });

      if (activeVehicleTrip && input.confirmCloseOpenTripId !== activeVehicleTrip.id) {
        throw new AppError("VEHICLE_BUSY", "This vehicle already has an active trip", {
          openTrip: {
            tripId: activeVehicleTrip.id,
            driverId: activeVehicleTrip.driverId,
            driverName: activeVehicleTrip.driver.name,
            startKm: activeVehicleTrip.startKm,
            startedAt: activeVehicleTrip.startedAt.toISOString(),
          },
        });
      }

      // CL-5: incoming reading must be >= open trip's startKm
      if (activeVehicleTrip && input.startKm < activeVehicleTrip.startKm) {
        throw new AppError(
          "ODOMETER_TOO_LOW",
          `Reading (${input.startKm} km) is lower than the open trip's start reading (${activeVehicleTrip.startKm} km)`,
          { minAllowedKm: activeVehicleTrip.startKm },
        );
      }

      // OD-2 / OD-3: startKm satisfies timeline at "now"
      // D3: enforce per-vehicle odometer photo requirement at end
    if (vehicle.requireOdometerPhoto && !input.odometerPhotoId) {
      throw new AppError(
        "VALIDATION_FAILED",
        "An odometer photo is required to end a trip on this vehicle",
      );
    }

    const timelineCheck = await assertVehicleReadingAllowed(tx, vehicle, {
        readingKm: input.startKm,
        eventAt: startedAt,
        isNow: true,
      });

      let closedOpenTrip: Trip | null = null;
      if (activeVehicleTrip) {
        // CL-5 / CL-11: close previous trip with NEXT_TRIP_START, unverified, PENDING
        closedOpenTrip = await tx.trip.update({
          where: { id: activeVehicleTrip.id },
          data: {
            status: "CLOSED",
            endKm: input.startKm,
            distanceKm: input.startKm - activeVehicleTrip.startKm,
            endedAt: startedAt,
            closedById: ctx.user.id,
            closureType: "NEXT_DRIVER",
            endKmSource: "NEXT_TRIP_START",
            isVerified: false,
            reviewStatus: "PENDING",
            reviewReason: "NEXT_DRIVER_CLOSURE",
          },
        });
      }

      // D3: enforce per-vehicle odometer photo requirement at start
      if (vehicle.requireOdometerPhoto && !input.odometerPhotoId) {
        throw new AppError(
          "VALIDATION_FAILED",
          "An odometer photo is required to start a trip on this vehicle",
        );
      }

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

      if (input.odometerPhotoId) {
        await linkPendingAttachmentInTx(
          tx,
          { id: ctx.user.id, role: ctx.user.role },
          input.odometerPhotoId,
          { parentType: "trip", parentId: trip.id },
        );
      }

      // OD-3: update vehicle.currentOdometer in the same transaction
      if (timelineCheck.nextCurrentOdometer !== vehicle.currentOdometer) {
        await tx.vehicle.update({
          where: { id: vehicle.id },
          data: { currentOdometer: timelineCheck.nextCurrentOdometer },
        });
      }

      // CL-7: cap any earlier unresolved closed trips on this vehicle
      await applyUpperBoundCL7(tx, vehicle.id, input.startKm);

      if (closedOpenTrip && activeVehicleTrip) {
        await deps.onBeforeHandoverCreate?.();

        // HO-1 / CL-11: record handover
        const handover = await tx.handoverRecord.create({
          data: {
            vehicleId: vehicle.id,
            fromDriverId: activeVehicleTrip.driverId,
            toDriverId: ctx.user.id,
            closedTripId: closedOpenTrip.id,
            openedTripId: trip.id,
            handoverAt: startedAt,
            odometerKm: input.startKm,
            condition: input.handoverCondition ?? "GOOD",
            notes: input.handoverNotes?.trim() || null,
          },
        });

        await audit.record(tx, {
          actorId: ctx.user.id,
          action: "TRIP_CLOSED",
          entityType: "Trip",
          entityId: closedOpenTrip.id,
          before: toTripAuditSnapshot(activeVehicleTrip),
          after: toTripAuditSnapshot(closedOpenTrip),
          reason: "NEXT_DRIVER",
          requestId: ctx.requestId,
        });

        await audit.record(tx, {
          actorId: ctx.user.id,
          action: "HANDOVER_CREATED",
          entityType: "HandoverRecord",
          entityId: handover.id,
          after: {
            vehicleId: vehicle.id,
            fromDriverId: activeVehicleTrip.driverId,
            toDriverId: ctx.user.id,
            closedTripId: closedOpenTrip.id,
            openedTripId: trip.id,
            odometerKm: input.startKm,
            condition: handover.condition,
          },
          requestId: ctx.requestId,
        });
      }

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

    // CL-1 vs CL-2: choose live or late closure automatically from trip age
    const ageHours = (endedAt.getTime() - trip.startedAt.getTime()) / (60 * 60 * 1000);
    const isLate = ageHours > config.STALE_TRIP_HOURS;

    // TR-4: endKm >= startKm
    if (!Number.isInteger(input.endKm) || input.endKm < trip.startKm) {
      throw new AppError(
        "ODOMETER_TOO_LOW",
        `End reading (${input.endKm} km) cannot be lower than start reading (${trip.startKm} km)`,
        { minAllowedKm: trip.startKm },
      );
    }

    // CL-6: In CL-2, reading must be <= endKmUpperBound when a bound exists; driver cannot override.
    if (isLate && trip.endKmUpperBound !== null && input.endKm > trip.endKmUpperBound) {
      throw new AppError(
        "ODOMETER_OUT_OF_RANGE",
        `End reading (${input.endKm} km) exceeds the upper bound (${trip.endKmUpperBound} km)`,
        { minAllowedKm: trip.startKm, maxAllowedKm: trip.endKmUpperBound },
      );
    }

    // D3: enforce per-vehicle odometer photo requirement at end
    if (vehicle.requireOdometerPhoto && !input.odometerPhotoId) {
      throw new AppError(
        "VALIDATION_FAILED",
        "An odometer photo is required to end a trip on this vehicle",
      );
    }

    const timelineCheck = await assertVehicleReadingAllowed(tx, vehicle, {
      readingKm: input.endKm,
      eventAt: endedAt,
      isNow: true,
    });

    const distanceKm = input.endKm - trip.startKm;

    let closureType: ClosureType;
    let endKmSource: EndKmSource;
    let isVerified: boolean;
    let reviewStatus: ReviewStatus;
    let reviewReason: ReviewReason | null;

    if (isLate) {
      // CL-2: Late close -> DRIVER_LATE, isVerified false, PENDING (LATE_CLOSURE)
      closureType = "DRIVER_LATE";
      endKmSource = "DRIVER_LATE";
      isVerified = false;
      reviewStatus = "PENDING";
      reviewReason = "LATE_CLOSURE";
    } else {
      // CL-1: Live close -> DRIVER_LIVE, isVerified true, NONE (or PENDING if TR-6 flagged)
      closureType = "DRIVER_LIVE";
      endKmSource = "DRIVER_LIVE";
      isVerified = true;
      reviewStatus = "NONE";
      reviewReason = null;
      if (distanceKm === 0) {
        reviewStatus = "PENDING";
        reviewReason = "ZERO_DISTANCE";
      } else if (distanceKm > config.ANOMALY_TRIP_KM) {
        reviewStatus = "PENDING";
        reviewReason = "LARGE_DISTANCE";
      }
    }

    const closed = await tx.trip.update({
      where: { id: trip.id },
      data: {
        status: "CLOSED",
        endKm: input.endKm,
        distanceKm,
        endedAt,
        closedById: ctx.user.id,
        closureType,
        endKmSource,
        isVerified,
        reviewStatus,
        reviewReason,
      },
    });

    if (input.odometerPhotoId) {
      await linkPendingAttachmentInTx(
        tx,
        { id: ctx.user.id, role: ctx.user.role },
        input.odometerPhotoId,
        { parentType: "trip", parentId: closed.id },
      );
    }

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
      reason: closureType,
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
  attachments: {
    select: {
      id: true,
      kind: true,
      mime: true,
    },
  },
  closedBy: {
    select: {
      id: true,
      name: true,
      loginId: true,
    },
  },
  reviewedBy: {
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
export type ActiveTripWithStale = TripWithRelations & { isStale: boolean };

export interface AdminHomeCounts {
  staleTripsCount: number;
  pendingReviewsCount: number;
}

/**
 * Compute the UTC cutoff timestamp before which an ACTIVE trip is considered stale (> STALE_TRIP_HOURS).
 */
export function getStaleCutoff(now: Date = new Date()): Date {
  const config = getConfig();
  return new Date(now.getTime() - config.STALE_TRIP_HOURS * 60 * 60 * 1000);
}

/**
 * Return true when an ACTIVE trip's startedAt is strictly older than STALE_TRIP_HOURS.
 */
export function isTripStale(startedAt: Date, now: Date = new Date()): boolean {
  return startedAt.getTime() < getStaleCutoff(now).getTime();
}

/**
 * Get the caller's currently ACTIVE trip, if any, along with its staleness flag.
 */
export async function getActiveTrip(
  prisma: PrismaClient,
  ctx: ServiceContext,
  deps?: TripClockDeps,
): Promise<ActiveTripWithStale | null> {
  requireAuth(ctx.user);
  const now = deps?.now ?? new Date();

  const trip = await prisma.trip.findFirst({
    where: {
      driverId: ctx.user.id,
      status: "ACTIVE",
      voidedAt: null,
    },
    include: TRIP_RELATIONS_INCLUDE,
  });

  if (!trip) {
    return null;
  }

  return {
    ...trip,
    isStale: isTripStale(trip.startedAt, now),
  };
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

  let orderBy: Prisma.TripOrderByWithRelationInput[];
  switch (input.sort) {
    case "startedAt_asc":
      orderBy = [{ startedAt: "asc" }];
      break;
    case "distanceKm_desc":
      orderBy = [{ distanceKm: "desc" }, { startedAt: "desc" }];
      break;
    case "distanceKm_asc":
      orderBy = [{ distanceKm: "asc" }, { startedAt: "desc" }];
      break;
    default:
      orderBy = [{ startedAt: "desc" }];
  }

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
      ...(input.from !== undefined ? { gte: parseDateRangeStartUtc(input.from) } : {}),
      ...(input.to !== undefined ? { lte: parseDateRangeEndUtc(input.to) } : {}),
    };
  }

  const [total, items] = await Promise.all([
    prisma.trip.count({ where }),
    prisma.trip.findMany({
      where,
      include: TRIP_RELATIONS_INCLUDE,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items,
    meta: { page, pageSize, total },
  };
}

export interface TripAuditEntry {
  id: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  requestId: string;
  createdAt: Date;
}

export type TripDetailWithAudit = TripWithRelations & {
  auditTrail: TripAuditEntry[];
};

/**
 * Get a single trip by ID with its closure story and audit trail.
 * Drivers can only view their own trips.
 */
export async function getTripById(
  prisma: PrismaClient,
  ctx: ServiceContext,
  tripId: string,
): Promise<TripDetailWithAudit> {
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

  const audits = await prisma.auditLog.findMany({
    where: {
      entityType: "Trip",
      entityId: trip.id,
    },
    include: {
      actor: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return {
    ...trip,
    auditTrail: audits.map((a) => ({
      id: a.id,
      action: a.action,
      actorId: a.actorId,
      actorName: a.actor?.name ?? null,
      before: a.before,
      after: a.after,
      reason: a.reason,
      requestId: a.requestId,
      createdAt: a.createdAt,
    })),
  };
}

/**
 * CL-3 / CL-9: "I don't remember" closure by the trip's driver.
 * Closes the trip with endKm = null, endKmSource = UNKNOWN, review PENDING (UNKNOWN_END),
 * freeing the vehicle immediately.
 */
export async function endTripUnknown(
  prisma: PrismaClient,
  ctx: ServiceContext,
  tripId: string,
  deps: TripClockDeps = {},
): Promise<Trip> {
  requireAuth(ctx.user);

  // TR-5: Server time is authoritative
  const endedAt = deps.now ?? new Date();

  return prisma.$transaction(
    async (tx) => {
      const initialTrip = await tx.trip.findUnique({ where: { id: tripId } });
      if (!initialTrip || initialTrip.voidedAt !== null) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }

      // TR-9: Lock vehicle row first
      await tx.$queryRaw`
        SELECT id FROM "Vehicle" WHERE id = ${initialTrip.vehicleId} FOR UPDATE
      `;

      const trip = await tx.trip.findUnique({ where: { id: tripId } });
      if (!trip || trip.voidedAt !== null) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }

      if (trip.driverId !== ctx.user.id) {
        throw new AppError("FORBIDDEN", "Only the driver who started this trip can end it");
      }
      if (trip.status !== "ACTIVE") {
        throw new AppError("TRIP_NOT_ACTIVE", "This trip is already closed");
      }

      const closed = await tx.trip.update({
        where: { id: trip.id },
        data: {
          status: "CLOSED",
          endKm: null,
          distanceKm: null,
          endedAt,
          closedById: ctx.user.id,
          closureType: "DRIVER_UNKNOWN",
          endKmSource: "UNKNOWN",
          isVerified: false,
          reviewStatus: "PENDING",
          reviewReason: "UNKNOWN_END",
        },
      });

      await audit.record(tx, {
        actorId: ctx.user.id,
        action: "TRIP_CLOSED",
        entityType: "Trip",
        entityId: closed.id,
        before: toTripAuditSnapshot(trip),
        after: toTripAuditSnapshot(closed),
        reason: "DRIVER_UNKNOWN",
        requestId: ctx.requestId,
      });

      return closed;
    },
    { maxWait: 30_000, timeout: 45_000 },
  );
}

/**
 * CL-4 / CL-6: Admin close with mandatory reason and kind ESTIMATE or CONFIRMED.
 * Out-of-bound readings require overrideBound = true.
 */
export async function adminCloseTrip(
  prisma: PrismaClient,
  ctx: ServiceContext,
  tripId: string,
  input: AdminCloseTripInput,
  deps: TripClockDeps = {},
): Promise<Trip> {
  requireAdmin(ctx);

  const reason = input.reason.trim();
  if (!reason) {
    throw new AppError("REASON_REQUIRED", "A reason is required when closing a trip as admin");
  }

  const endedAt = deps.now ?? new Date();

  return prisma.$transaction(
    async (tx) => {
      const initialTrip = await tx.trip.findUnique({ where: { id: tripId } });
      if (!initialTrip || initialTrip.voidedAt !== null) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }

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
      if (trip.status !== "ACTIVE") {
        throw new AppError("TRIP_NOT_ACTIVE", "This trip is already closed");
      }

      if (!Number.isInteger(input.endKm) || input.endKm < trip.startKm) {
        throw new AppError(
          "ODOMETER_TOO_LOW",
          `End reading (${input.endKm} km) cannot be lower than start reading (${trip.startKm} km)`,
          { minAllowedKm: trip.startKm },
        );
      }

      // CL-6: Bound check with explicit admin override
      if (
        trip.endKmUpperBound !== null &&
        input.endKm > trip.endKmUpperBound &&
        !input.overrideBound
      ) {
        throw new AppError(
          "ODOMETER_OUT_OF_RANGE",
          `End reading (${input.endKm} km) exceeds the upper bound (${trip.endKmUpperBound} km); confirm override to proceed`,
          {
            minAllowedKm: trip.startKm,
            maxAllowedKm: trip.endKmUpperBound,
            requiresOverride: true,
          },
        );
      }

      const endKmSource: EndKmSource =
        input.kind === "CONFIRMED" ? "ADMIN_CONFIRMED" : "ADMIN_ESTIMATE";
      const isVerified = input.kind === "CONFIRMED";
      const distanceKm = input.endKm - trip.startKm;

      const closed = await tx.trip.update({
        where: { id: trip.id },
        data: {
          status: "CLOSED",
          endKm: input.endKm,
          distanceKm,
          endedAt,
          closedById: ctx.user.id,
          closureType: "ADMIN",
          closureReason: reason,
          endKmSource,
          isVerified,
          reviewStatus: "RESOLVED",
          reviewedById: ctx.user.id,
          reviewedAt: endedAt,
        },
      });

      // OD-3: update vehicle.currentOdometer if this reading is higher
      if (input.endKm > vehicle.currentOdometer) {
        await tx.vehicle.update({
          where: { id: vehicle.id },
          data: { currentOdometer: input.endKm },
        });
      }

      await audit.record(tx, {
        actorId: ctx.user.id,
        action: "TRIP_CLOSED",
        entityType: "Trip",
        entityId: closed.id,
        before: toTripAuditSnapshot(trip),
        after: toTripAuditSnapshot(closed),
        reason,
        requestId: ctx.requestId,
      });

      return closed;
    },
    { maxWait: 30_000, timeout: 45_000 },
  );
}

/**
 * CL-8 / TR-7: Admin review resolution. Sets endKm within [startKm, endKmUpperBound],
 * marks isVerified = true and reviewStatus = RESOLVED, with a mandatory note.
 */
export async function resolveTripReview(
  prisma: PrismaClient,
  ctx: ServiceContext,
  tripId: string,
  input: ResolveTripReviewInput,
  deps: TripClockDeps = {},
): Promise<Trip> {
  requireAdmin(ctx);

  const note = input.note.trim();
  if (!note) {
    throw new AppError("REASON_REQUIRED", "A note is required to resolve a trip review");
  }

  const now = deps.now ?? new Date();

  return prisma.$transaction(
    async (tx) => {
      const initialTrip = await tx.trip.findUnique({ where: { id: tripId } });
      if (!initialTrip || initialTrip.voidedAt !== null) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }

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
      if (trip.status !== "CLOSED" || trip.reviewStatus !== "PENDING") {
        throw new AppError("VALIDATION_FAILED", "This trip does not have a pending review");
      }

      if (input.acknowledgeUnresolved) {
        const acknowledged = await tx.trip.update({
          where: { id: trip.id },
          data: {
            endKm: null,
            distanceKm: null,
            isVerified: false,
            reviewStatus: "RESOLVED",
            reviewNote: note,
            reviewedById: ctx.user.id,
            reviewedAt: now,
          },
        });

        await audit.record(tx, {
          actorId: ctx.user.id,
          action: "TRIP_REVIEW_RESOLVED",
          entityType: "Trip",
          entityId: acknowledged.id,
          before: toTripAuditSnapshot(trip),
          after: toTripAuditSnapshot(acknowledged),
          reason: note,
          requestId: ctx.requestId,
        });

        return acknowledged;
      }

      if (input.endKm === null || input.endKm === undefined) {
        throw new AppError("VALIDATION_FAILED", "Enter an end reading or mark unresolved");
      }

      if (!Number.isInteger(input.endKm) || input.endKm < trip.startKm) {
        throw new AppError(
          "ODOMETER_TOO_LOW",
          `End reading (${input.endKm} km) cannot be lower than start reading (${trip.startKm} km)`,
          { minAllowedKm: trip.startKm },
        );
      }

      if (
        trip.endKmUpperBound !== null &&
        input.endKm > trip.endKmUpperBound &&
        !input.overrideBound
      ) {
        throw new AppError(
          "ODOMETER_OUT_OF_RANGE",
          `End reading (${input.endKm} km) exceeds the upper bound (${trip.endKmUpperBound} km)`,
          {
            minAllowedKm: trip.startKm,
            maxAllowedKm: trip.endKmUpperBound,
            requiresOverride: true,
          },
        );
      }

      const distanceKm = input.endKm - trip.startKm;

      const resolved = await tx.trip.update({
        where: { id: trip.id },
        data: {
          endKm: input.endKm,
          distanceKm,
          isVerified: true,
          reviewStatus: "RESOLVED",
          reviewNote: note,
          reviewedById: ctx.user.id,
          reviewedAt: now,
        },
      });

      if (input.endKm > vehicle.currentOdometer) {
        await tx.vehicle.update({
          where: { id: vehicle.id },
          data: { currentOdometer: input.endKm },
        });
      }

      await audit.record(tx, {
        actorId: ctx.user.id,
        action: "TRIP_REVIEW_RESOLVED",
        entityType: "Trip",
        entityId: resolved.id,
        before: toTripAuditSnapshot(trip),
        after: toTripAuditSnapshot(resolved),
        reason: note,
        requestId: ctx.requestId,
      });

      return resolved;
    },
    { maxWait: 30_000, timeout: 45_000 },
  );
}

/**
 * TR-7: Admin correction of a closed trip with mandatory reason and audit row.
 */
export async function correctTrip(
  prisma: PrismaClient,
  ctx: ServiceContext,
  tripId: string,
  input: CorrectTripInput,
): Promise<Trip> {
  requireAdmin(ctx);

  const reason = input.reason.trim();
  if (!reason) {
    throw new AppError("REASON_REQUIRED", "A reason is required to correct a trip");
  }

  return prisma.$transaction(
    async (tx) => {
      const initialTrip = await tx.trip.findUnique({ where: { id: tripId } });
      if (!initialTrip || initialTrip.voidedAt !== null) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }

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
      if (trip.status !== "CLOSED") {
        throw new AppError("VALIDATION_FAILED", "Only closed trips can be corrected");
      }

      const nextStartKm = input.startKm ?? trip.startKm;
      const nextEndKm = input.endKm !== undefined ? input.endKm : trip.endKm;

      if (!Number.isInteger(nextStartKm) || nextStartKm < 0) {
        throw new AppError("ODOMETER_TOO_LOW", "Start reading must be a non-negative integer");
      }
      if (nextEndKm !== null && (!Number.isInteger(nextEndKm) || nextEndKm < nextStartKm)) {
        throw new AppError(
          "ODOMETER_TOO_LOW",
          `End reading (${nextEndKm} km) cannot be lower than start reading (${nextStartKm} km)`,
          { minAllowedKm: nextStartKm },
        );
      }

      const nextDistanceKm = nextEndKm !== null ? nextEndKm - nextStartKm : null;

      const updated = await tx.trip.update({
        where: { id: trip.id },
        data: {
          startKm: nextStartKm,
          endKm: nextEndKm,
          distanceKm: nextDistanceKm,
          ...(input.destination !== undefined ? { destination: input.destination } : {}),
        },
      });

      const highest = Math.max(nextStartKm, nextEndKm ?? 0);
      if (highest > vehicle.currentOdometer) {
        await tx.vehicle.update({
          where: { id: vehicle.id },
          data: { currentOdometer: highest },
        });
      }

      await audit.record(tx, {
        actorId: ctx.user.id,
        action: "TRIP_CORRECTED",
        entityType: "Trip",
        entityId: updated.id,
        before: toTripAuditSnapshot(trip),
        after: toTripAuditSnapshot(updated),
        reason,
        requestId: ctx.requestId,
      });

      return updated;
    },
    { maxWait: 30_000, timeout: 45_000 },
  );
}

/**
 * TR-8: Admin void a trip with a mandatory reason (never hard-deleted).
 * Voided trips are excluded from totals.
 */
export async function voidTrip(
  prisma: PrismaClient,
  ctx: ServiceContext,
  tripId: string,
  input: VoidTripInput,
  deps: TripClockDeps = {},
): Promise<Trip> {
  requireAdmin(ctx);

  const reason = input.reason.trim();
  if (!reason) {
    throw new AppError("REASON_REQUIRED", "A reason is required to void a trip");
  }

  const now = deps.now ?? new Date();

  return prisma.$transaction(
    async (tx) => {
      const initialTrip = await tx.trip.findUnique({ where: { id: tripId } });
      if (!initialTrip || initialTrip.voidedAt !== null) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }

      await tx.$queryRaw`
        SELECT id FROM "Vehicle" WHERE id = ${initialTrip.vehicleId} FOR UPDATE
      `;

      const trip = await tx.trip.findUnique({ where: { id: tripId } });
      if (!trip || trip.voidedAt !== null) {
        throw new AppError("NOT_FOUND", "Trip not found");
      }

      const voided = await tx.trip.update({
        where: { id: trip.id },
        data: {
          voidedAt: now,
          voidedById: ctx.user.id,
          voidReason: reason,
          ...(trip.status === "ACTIVE" ? { status: "CLOSED", endedAt: now } : {}),
        },
      });

      await audit.record(tx, {
        actorId: ctx.user.id,
        action: "TRIP_VOIDED",
        entityType: "Trip",
        entityId: voided.id,
        before: toTripAuditSnapshot(trip),
        after: toTripAuditSnapshot(voided),
        reason,
        requestId: ctx.requestId,
      });

      return voided;
    },
    { maxWait: 30_000, timeout: 45_000 },
  );
}

/**
 * CL-10 / TR-8: Compute verified, unverified, and unresolved distance buckets for a set of trips.
 * Voided trips and unresolved (null distanceKm) trips are never added into verified/unverified totals.
 */
export function summarizeTripBuckets(
  trips: ReadonlyArray<
    Pick<Trip, "distanceKm" | "isVerified" | "endKmUpperBound" | "voidedAt">
  >,
): TripBucketsSummary {
  let verifiedKm = 0;
  let unverifiedKm = 0;
  let unresolvedCount = 0;
  let unresolvedUpperBoundKm = 0;
  let unresolvedTripsWithNoBound = 0;

  for (const trip of trips) {
    if (trip.voidedAt !== null) {
      continue;
    }
    if (trip.distanceKm === null) {
      unresolvedCount += 1;
      if (trip.endKmUpperBound !== null) {
        unresolvedUpperBoundKm += trip.endKmUpperBound;
      } else {
        unresolvedTripsWithNoBound += 1;
      }
      continue;
    }
    if (trip.isVerified) {
      verifiedKm += trip.distanceKm;
    } else {
      unverifiedKm += trip.distanceKm;
    }
  }

  return {
    verifiedKm,
    unverifiedKm,
    unresolvedCount,
    unresolvedUpperBoundKm,
    unresolvedTripsWithNoBound,
  };
}

/**
 * List PENDING review trips with driver, vehicle, upper bound provenance,
 * nearby timeline readings (fuel, maintenance, handover, trip starts), and bulk-confirm eligibility.
 */
export async function getReviewQueue(
  prisma: PrismaClient,
  ctx: ServiceContext,
): Promise<ReviewQueueResult> {
  requireAdmin(ctx);

  const config = getConfig();
  const pendingTrips = await prisma.trip.findMany({
    where: {
      reviewStatus: "PENDING",
      voidedAt: null,
    },
    include: TRIP_RELATIONS_INCLUDE,
    orderBy: { startedAt: "asc" },
  });

  const vehicleIds = Array.from(new Set(pendingTrips.map((t) => t.vehicleId)));
  const timelineByVehicle = new Map<string, TimelineEvent[]>();
  await Promise.all(
    vehicleIds.map(async (vehicleId) => {
      timelineByVehicle.set(vehicleId, await loadVehicleTimeline(prisma, vehicleId));
    }),
  );

  const items: ReviewQueueItem[] = [];
  const bulkTripIds: string[] = [];
  let bulkTotalKm = 0;

  for (const trip of pendingTrips) {
    const events = timelineByVehicle.get(trip.vehicleId) ?? [];
    const upperKm = trip.endKmUpperBound;

    const boundEvent =
      upperKm !== null
        ? events.find(
            (ev) =>
              ev.entityId !== trip.id &&
              ev.at.getTime() >= trip.startedAt.getTime() &&
              ev.km === upperKm,
          ) ?? null
        : null;

    const nearbyReadings = events
      .filter(
        (ev) =>
          ev.entityId !== trip.id &&
          ev.at.getTime() >= trip.startedAt.getTime() &&
          ev.km >= trip.startKm &&
          (upperKm === null || ev.km <= upperKm),
      )
      .slice(0, 20);

    const distance = trip.distanceKm ?? (trip.endKm !== null ? trip.endKm - trip.startKm : null);
    const bulkEligible =
      trip.endKm !== null &&
      upperKm !== null &&
      trip.endKm === upperKm &&
      distance !== null &&
      distance < config.ANOMALY_TRIP_KM;

    if (bulkEligible && distance !== null) {
      bulkTripIds.push(trip.id);
      bulkTotalKm += distance;
    }

    items.push({
      ...trip,
      boundSource: boundEvent
        ? { source: boundEvent.source, at: boundEvent.at, km: boundEvent.km }
        : null,
      nearbyReadings,
      bulkEligible,
    });
  }

  return {
    items,
    bulkSummary: {
      count: bulkTripIds.length,
      totalKm: bulkTotalKm,
      tripIds: bulkTripIds,
    },
  };
}

/**
 * Bulk-confirm pending trips whose endKm equals endKmUpperBound and distance < ANOMALY_TRIP_KM.
 */
export async function bulkConfirmReviews(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: BulkConfirmReviewsInput = {},
  deps: TripClockDeps = {},
): Promise<{ confirmedCount: number; totalKm: number; tripIds: string[] }> {
  requireAdmin(ctx);

  const config = getConfig();
  const now = deps.now ?? new Date();
  const note = input.note?.trim() || "Bulk confirmed within upper bound";

  return prisma.$transaction(
    async (tx) => {
      const candidates = await tx.trip.findMany({
        where: {
          reviewStatus: "PENDING",
          status: "CLOSED",
          voidedAt: null,
          ...(input.tripIds && input.tripIds.length > 0
            ? { id: { in: [...input.tripIds] } }
            : {}),
        },
        orderBy: { startedAt: "asc" },
      });

      const confirmedIds: string[] = [];
      let totalKm = 0;

      for (const trip of candidates) {
        if (trip.endKm === null || trip.endKmUpperBound === null) {
          continue;
        }
        if (trip.endKm !== trip.endKmUpperBound) {
          continue;
        }
        const dist = trip.distanceKm ?? trip.endKm - trip.startKm;
        if (dist >= config.ANOMALY_TRIP_KM) {
          continue;
        }

        const updated = await tx.trip.update({
          where: { id: trip.id },
          data: {
            distanceKm: dist,
            isVerified: true,
            reviewStatus: "RESOLVED",
            reviewNote: note,
            reviewedById: ctx.user.id,
            reviewedAt: now,
          },
        });

        await audit.record(tx, {
          actorId: ctx.user.id,
          action: "TRIP_REVIEW_RESOLVED",
          entityType: "Trip",
          entityId: updated.id,
          before: toTripAuditSnapshot(trip),
          after: toTripAuditSnapshot(updated),
          reason: note,
          requestId: ctx.requestId,
        });

        confirmedIds.push(updated.id);
        totalKm += dist;
      }

      return {
        confirmedCount: confirmedIds.length,
        totalKm,
        tripIds: confirmedIds,
      };
    },
    { maxWait: 30_000, timeout: 45_000 },
  );
}

/**
 * List all ACTIVE trips older than STALE_TRIP_HOURS (AL-1). Admin-only.
 */
export async function listStaleActiveTrips(
  prisma: PrismaClient,
  ctx: ServiceContext,
  deps?: TripClockDeps,
): Promise<TripWithRelations[]> {
  requireAdmin(ctx);
  const cutoff = getStaleCutoff(deps?.now ?? new Date());

  return prisma.trip.findMany({
    where: {
      status: "ACTIVE",
      voidedAt: null,
      startedAt: { lt: cutoff },
    },
    include: TRIP_RELATIONS_INCLUDE,
    orderBy: { startedAt: "asc" },
  });
}

/**
 * Counts of stale ACTIVE trips and pending review trips for the admin home ledger (AL-1).
 */
export async function getAdminHomeCounts(
  prisma: PrismaClient,
  ctx: ServiceContext,
  deps?: TripClockDeps,
): Promise<AdminHomeCounts> {
  requireAdmin(ctx);
  const cutoff = getStaleCutoff(deps?.now ?? new Date());

  const [staleTripsCount, pendingReviewsCount] = await Promise.all([
    prisma.trip.count({
      where: {
        status: "ACTIVE",
        voidedAt: null,
        startedAt: { lt: cutoff },
      },
    }),
    prisma.trip.count({
      where: {
        voidedAt: null,
        reviewStatus: "PENDING",
      },
    }),
  ]);

  return {
    staleTripsCount,
    pendingReviewsCount,
  };
}
