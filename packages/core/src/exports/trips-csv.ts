import { Prisma, type PrismaClient } from "@vkm/db";
import { requireAdmin, type ServiceContext } from "../auth";
import { getConfig } from "../config";
import { parseDateRangeEndUtc, parseDateRangeStartUtc } from "../timezone";
import type { ListTripsServiceInput } from "../trips";

export const TRIPS_CSV_HEADERS = [
  "Trip ID",
  "Vehicle",
  "Vehicle Name",
  "Driver",
  "Start km",
  "End km",
  "Distance km",
  "Started (IST)",
  "Ended (IST)",
  "Status",
  "Closure Type",
  "End km Source",
  "Verified",
  "Review Status",
  "Destination",
] as const;

export interface TripCsvRowData {
  id: string;
  startKm: number;
  endKm: number | null;
  distanceKm: number | null;
  startedAt: Date;
  endedAt: Date | null;
  status: string;
  closureType: string | null;
  endKmSource: string | null;
  isVerified: boolean;
  reviewStatus: string;
  destination: string | null;
  vehicle: { registrationNo: string; name: string };
  driver: { name: string };
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Escape a single CSV cell per RFC 4180 and neutralize spreadsheet formula injection
 * by prefixing cells starting with =, +, -, @, tab, or CR with a single quote.
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  let str = String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatIstTimestamp(date: Date | null, timeZone: string): string {
  if (!date) return "";
  let fmt = formatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-IN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone,
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt.format(date);
}

export function formatTripCsvRow(row: TripCsvRowData, timeZone: string): string {
  const cells = [
    row.id,
    row.vehicle.registrationNo,
    row.vehicle.name,
    row.driver.name,
    row.startKm,
    row.endKm,
    row.distanceKm,
    formatIstTimestamp(row.startedAt, timeZone),
    formatIstTimestamp(row.endedAt, timeZone),
    row.status,
    row.closureType,
    row.endKmSource,
    row.isVerified ? "Yes" : "No",
    row.reviewStatus,
    row.destination,
  ];
  return `${cells.map(escapeCsvCell).join(",")}\r\n`;
}

/**
 * Stream CSV chunks for trips matching the same filters as GET /trips.
 * Uses cursor-based keyset batches so large exports never load every row into memory.
 */
export async function* streamTripsCsv(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: Omit<ListTripsServiceInput, "page" | "pageSize"> = {},
  batchSize = 1000,
): AsyncGenerator<string, void, undefined> {
  requireAdmin(ctx);
  const timeZone = getConfig().APP_TIMEZONE;

  yield `${TRIPS_CSV_HEADERS.map(escapeCsvCell).join(",")}\r\n`;

  const where: Prisma.TripWhereInput = {
    voidedAt: null,
    ...(input.driverId ? { driverId: input.driverId } : {}),
    ...(input.vehicleId ? { vehicleId: input.vehicleId } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(input.reviewStatus ? { reviewStatus: input.reviewStatus } : {}),
    ...(input.from || input.to
      ? {
          startedAt: {
            ...(input.from ? { gte: parseDateRangeStartUtc(input.from, timeZone) } : {}),
            ...(input.to ? { lte: parseDateRangeEndUtc(input.to, timeZone) } : {}),
          },
        }
      : {}),
  };

  let orderBy: Prisma.TripOrderByWithRelationInput[];
  switch (input.sort) {
    case "startedAt_asc":
      orderBy = [{ startedAt: "asc" }, { id: "asc" }];
      break;
    case "distanceKm_desc":
      orderBy = [{ distanceKm: "desc" }, { id: "asc" }];
      break;
    case "distanceKm_asc":
      orderBy = [{ distanceKm: "asc" }, { id: "asc" }];
      break;
    default:
      orderBy = [{ startedAt: "desc" }, { id: "asc" }];
  }

  let cursorId: string | undefined;

  while (true) {
    const batch = await prisma.trip.findMany({
      where,
      select: {
        id: true,
        startKm: true,
        endKm: true,
        distanceKm: true,
        startedAt: true,
        endedAt: true,
        status: true,
        closureType: true,
        endKmSource: true,
        isVerified: true,
        reviewStatus: true,
        destination: true,
        vehicle: { select: { registrationNo: true, name: true } },
        driver: { select: { name: true } },
      },
      orderBy,
      take: batchSize,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });

    if (batch.length === 0) {
      break;
    }

    let chunk = "";
    for (const row of batch) {
      chunk += formatTripCsvRow(row, timeZone);
    }
    yield chunk;

    if (batch.length < batchSize) {
      break;
    }
    cursorId = batch[batch.length - 1]!.id;
  }
}
