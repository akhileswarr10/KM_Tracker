import type { Prisma, PrismaClient } from "@vkm/db";
import { AppError } from "../errors";

export type TimelineSource =
  | "TRIP_START"
  | "TRIP_END"
  | "FUEL"
  | "MAINTENANCE"
  | "HANDOVER";

export interface TimelineEvent {
  at: Date;
  km: number;
  source: TimelineSource;
  entityId: string;
}

export interface ValidateTimelineInput {
  readingKm: number;
  eventAt: Date;
  events: readonly TimelineEvent[];
  initialOdometer: number;
  currentOdometer: number;
  /** True when the reading is taken at "now" (OD-2: must be >= vehicle.currentOdometer). */
  isNow?: boolean;
}

export interface TimelineValidationResult {
  minAllowedKm: number;
  maxAllowedKm: number | null;
  nextCurrentOdometer: number;
}

/**
 * Pure timeline validation for OD-1 through OD-5.
 * Ensures readingKm is a whole non-negative integer, >= latest earlier reading,
 * and <= earliest later reading (and >= currentOdometer when taken "now").
 */
export function validateTimelineReading(input: ValidateTimelineInput): TimelineValidationResult {
  const { readingKm, eventAt, events, initialOdometer, currentOdometer, isNow = false } = input;

  // OD-1: whole kilometres, integer >= 0
  if (!Number.isInteger(readingKm) || readingKm < 0) {
    throw new AppError("ODOMETER_TOO_LOW", "Odometer reading must be a non-negative whole number");
  }

  // OD-2: For a reading taken "now", it must be >= vehicle.currentOdometer
  if (isNow && readingKm < currentOdometer) {
    throw new AppError(
      "ODOMETER_TOO_LOW",
      `Reading (${readingKm} km) is lower than the vehicle's current odometer (${currentOdometer} km)`,
      { minAllowedKm: currentOdometer },
    );
  }

  const eventMs = eventAt.getTime();
  let minAllowedKm = initialOdometer;
  let maxAllowedKm: number | null = null;

  for (const ev of events) {
    const evMs = ev.at.getTime();
    if (evMs <= eventMs) {
      // Ties at the exact same timestamp act as a lower bound (monotonic non-decreasing)
      if (ev.km > minAllowedKm) {
        minAllowedKm = ev.km;
      }
    } else {
      if (maxAllowedKm === null || ev.km < maxAllowedKm) {
        maxAllowedKm = ev.km;
      }
    }
  }

  if (readingKm < minAllowedKm) {
    throw new AppError(
      "ODOMETER_TOO_LOW",
      `Reading (${readingKm} km) is lower than the preceding reading (${minAllowedKm} km)`,
      { minAllowedKm, ...(maxAllowedKm !== null ? { maxAllowedKm } : {}) },
    );
  }

  if (maxAllowedKm !== null && readingKm > maxAllowedKm) {
    throw new AppError(
      "ODOMETER_OUT_OF_RANGE",
      `Reading (${readingKm} km) exceeds the following reading (${maxAllowedKm} km)`,
      { minAllowedKm, maxAllowedKm },
    );
  }

  return {
    minAllowedKm,
    maxAllowedKm,
    // OD-3: vehicle.currentOdometer is the highest reading on the timeline
    nextCurrentOdometer: Math.max(currentOdometer, readingKm),
  };
}

type DbLike = PrismaClient | Prisma.TransactionClient;

/**
 * Load all non-voided odometer timeline events for a vehicle.
 */
export async function loadVehicleTimeline(
  db: DbLike,
  vehicleId: string,
): Promise<TimelineEvent[]> {
  const [trips, fuels, maintenances, handovers] = await Promise.all([
    db.trip.findMany({
      where: { vehicleId, voidedAt: null },
      select: { id: true, startKm: true, startedAt: true, endKm: true, endedAt: true },
    }),
    db.fuelRecord.findMany({
      where: { vehicleId, voidedAt: null },
      select: { id: true, odometerKm: true, filledAt: true },
    }),
    db.maintenanceRecord.findMany({
      where: { vehicleId, voidedAt: null },
      select: { id: true, odometerKm: true, serviceDate: true },
    }),
    db.handoverRecord.findMany({
      where: { vehicleId },
      select: { id: true, odometerKm: true, handoverAt: true },
    }),
  ]);

  const events: TimelineEvent[] = [];

  for (const t of trips) {
    events.push({ at: t.startedAt, km: t.startKm, source: "TRIP_START", entityId: t.id });
    if (t.endKm !== null && t.endedAt !== null) {
      events.push({ at: t.endedAt, km: t.endKm, source: "TRIP_END", entityId: t.id });
    }
  }
  for (const f of fuels) {
    events.push({ at: f.filledAt, km: f.odometerKm, source: "FUEL", entityId: f.id });
  }
  for (const m of maintenances) {
    events.push({ at: m.serviceDate, km: m.odometerKm, source: "MAINTENANCE", entityId: m.id });
  }
  for (const h of handovers) {
    events.push({ at: h.handoverAt, km: h.odometerKm, source: "HANDOVER", entityId: h.id });
  }

  events.sort((a, b) => a.at.getTime() - b.at.getTime());
  return events;
}

/**
 * Repository-backed check for OD-2 / OD-3 / OD-5.
 */
export async function assertVehicleReadingAllowed(
  db: DbLike,
  vehicle: { id: string; initialOdometer: number; currentOdometer: number },
  params: { readingKm: number; eventAt: Date; isNow?: boolean },
): Promise<TimelineValidationResult> {
  const events = await loadVehicleTimeline(db, vehicle.id);
  return validateTimelineReading({
    readingKm: params.readingKm,
    eventAt: params.eventAt,
    events,
    initialOdometer: vehicle.initialOdometer,
    currentOdometer: vehicle.currentOdometer,
    ...(params.isNow !== undefined ? { isNow: params.isNow } : {}),
  });
}

/**
 * CL-7: Shared helper called inside every transaction that stores a new odometer reading
 * (trip start, fuel, maintenance, handover). Caps every earlier closed trip on the vehicle
 * with null endKmUpperBound and startKm <= readingKm.
 */
export async function applyUpperBoundCL7(
  tx: Prisma.TransactionClient,
  vehicleId: string,
  readingKm: number,
): Promise<number> {
  const result = await tx.trip.updateMany({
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
  return result.count;
}
