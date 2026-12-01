import type { PrismaClient } from "@vkm/db";
import type { ServiceContext } from "../auth";
import { getConfig } from "../config";
import { AppError } from "../errors";
import {
  endOfDayInTimeZoneUtc,
  getDateStringInTimeZone,
  startOfDayInTimeZoneUtc,
} from "../timezone";
import type { AdminDashboardDistanceBuckets } from "./admin";

export interface DriverDashboardActiveTrip {
  id: string;
  vehicleId: string;
  registrationNo: string;
  vehicleName: string;
  startKm: number;
  startedAt: string;
  destination: string | null;
  isStale: boolean;
}

export interface DriverDashboardStalePrompt {
  tripId: string;
  registrationNo: string;
  startedAt: string;
  hoursOpen: number;
}

export interface DriverDashboardRecentTrip {
  id: string;
  vehicleId: string;
  registrationNo: string;
  vehicleName: string;
  startedAt: string;
  endedAt: string | null;
  startKm: number;
  endKm: number | null;
  distanceKm: number | null;
  isVerified: boolean;
  reviewStatus: string;
  closureType: string | null;
}

export interface DriverDashboardRecentFuel {
  id: string;
  vehicleId: string;
  registrationNo: string;
  filledAt: string;
  odometerKm: number;
  litres: string;
  totalAmount: string;
}

export interface DriverDashboardDto {
  asOf: string;
  timeZone: string;
  driverName: string;
  activeTrip: DriverDashboardActiveTrip | null;
  staleTripPrompt: DriverDashboardStalePrompt | null;
  kmToday: AdminDashboardDistanceBuckets;
  kmThisMonth: AdminDashboardDistanceBuckets;
  recentTrips: DriverDashboardRecentTrip[];
  recentFuel: DriverDashboardRecentFuel[];
}

interface DriverTodayMonthKmRow {
  todayVerifiedKm: bigint;
  todayUnverifiedKm: bigint;
  todayUnresolvedCount: bigint;
  todayUnresolvedUpperBoundKm: bigint;
  monthVerifiedKm: bigint;
  monthUnverifiedKm: bigint;
  monthUnresolvedCount: bigint;
  monthUnresolvedUpperBoundKm: bigint;
}

function getMonthBoundsDateStr(todayStr: string): {
  monthStartStr: string;
  monthEndStr: string;
} {
  const [yearStr, monthStr] = todayStr.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    monthStartStr: `${yearStr}-${monthStr}-01`,
    monthEndStr: `${yearStr}-${monthStr}-${String(lastDay).padStart(2, "0")}`,
  };
}

/**
 * Driver dashboard data (D role only).
 * Returns active trip + stale prompt, today/month km buckets, recent trips, and recent fuel entries.
 */
export async function getDriverDashboard(
  prisma: PrismaClient,
  ctx: ServiceContext,
  now: Date = new Date(),
): Promise<DriverDashboardDto> {
  if (ctx.user.role !== "DRIVER") {
    throw new AppError("FORBIDDEN", "Driver access required");
  }

  const config = getConfig();
  const timeZone = config.APP_TIMEZONE;
  const todayStr = getDateStringInTimeZone(now, timeZone);
  const { monthStartStr, monthEndStr } = getMonthBoundsDateStr(todayStr);

  const todayStartUtc = startOfDayInTimeZoneUtc(todayStr, timeZone);
  const todayEndUtc = endOfDayInTimeZoneUtc(todayStr, timeZone);
  const monthStartUtc = startOfDayInTimeZoneUtc(monthStartStr, timeZone);
  const monthEndUtc = endOfDayInTimeZoneUtc(monthEndStr, timeZone);
  const staleCutoffMs = now.getTime() - config.STALE_TRIP_HOURS * 60 * 60 * 1000;

  const [activeRow, kmRows, recentTripRows, recentFuelRows] = await Promise.all([
    prisma.trip.findFirst({
      where: {
        driverId: ctx.user.id,
        status: "ACTIVE",
        voidedAt: null,
      },
      select: {
        id: true,
        startKm: true,
        startedAt: true,
        destination: true,
        vehicle: {
          select: { id: true, registrationNo: true, name: true },
        },
      },
      orderBy: { startedAt: "desc" },
    }),

    prisma.$queryRaw<DriverTodayMonthKmRow[]>`
      SELECT
        COALESCE(SUM("distanceKm") FILTER (WHERE "startedAt" >= ${todayStartUtc} AND "startedAt" <= ${todayEndUtc} AND "distanceKm" IS NOT NULL AND "isVerified" = true), 0)::bigint AS "todayVerifiedKm",
        COALESCE(SUM("distanceKm") FILTER (WHERE "startedAt" >= ${todayStartUtc} AND "startedAt" <= ${todayEndUtc} AND "distanceKm" IS NOT NULL AND "isVerified" = false), 0)::bigint AS "todayUnverifiedKm",
        COUNT(*) FILTER (WHERE "startedAt" >= ${todayStartUtc} AND "startedAt" <= ${todayEndUtc} AND "distanceKm" IS NULL)::bigint AS "todayUnresolvedCount",
        COALESCE(SUM(GREATEST("endKmUpperBound" - "startKm", 0)) FILTER (WHERE "startedAt" >= ${todayStartUtc} AND "startedAt" <= ${todayEndUtc} AND "distanceKm" IS NULL AND "endKmUpperBound" IS NOT NULL), 0)::bigint AS "todayUnresolvedUpperBoundKm",
        COALESCE(SUM("distanceKm") FILTER (WHERE "distanceKm" IS NOT NULL AND "isVerified" = true), 0)::bigint AS "monthVerifiedKm",
        COALESCE(SUM("distanceKm") FILTER (WHERE "distanceKm" IS NOT NULL AND "isVerified" = false), 0)::bigint AS "monthUnverifiedKm",
        COUNT(*) FILTER (WHERE "distanceKm" IS NULL)::bigint AS "monthUnresolvedCount",
        COALESCE(SUM(GREATEST("endKmUpperBound" - "startKm", 0)) FILTER (WHERE "distanceKm" IS NULL AND "endKmUpperBound" IS NOT NULL), 0)::bigint AS "monthUnresolvedUpperBoundKm"
      FROM "Trip"
      WHERE "driverId" = ${ctx.user.id}
        AND "voidedAt" IS NULL
        AND "status" = 'CLOSED'
        AND "startedAt" >= ${monthStartUtc}
        AND "startedAt" <= ${monthEndUtc}
    `,

    prisma.trip.findMany({
      where: {
        driverId: ctx.user.id,
        status: "CLOSED",
        voidedAt: null,
      },
      select: {
        id: true,
        startedAt: true,
        endedAt: true,
        startKm: true,
        endKm: true,
        distanceKm: true,
        isVerified: true,
        reviewStatus: true,
        closureType: true,
        vehicle: {
          select: { id: true, registrationNo: true, name: true },
        },
      },
      orderBy: { startedAt: "desc" },
      take: 5,
    }),

    prisma.fuelRecord.findMany({
      where: {
        recordedById: ctx.user.id,
        voidedAt: null,
      },
      select: {
        id: true,
        filledAt: true,
        odometerKm: true,
        litres: true,
        vehicle: {
          select: { id: true, registrationNo: true },
        },
        expense: {
          select: { amount: true },
        },
      },
      orderBy: { filledAt: "desc" },
      take: 5,
    }),
  ]);

  const isStale = activeRow ? activeRow.startedAt.getTime() < staleCutoffMs : false;
  const activeTrip: DriverDashboardActiveTrip | null = activeRow
    ? {
        id: activeRow.id,
        vehicleId: activeRow.vehicle.id,
        registrationNo: activeRow.vehicle.registrationNo,
        vehicleName: activeRow.vehicle.name,
        startKm: activeRow.startKm,
        startedAt: activeRow.startedAt.toISOString(),
        destination: activeRow.destination,
        isStale,
      }
    : null;

  const staleTripPrompt: DriverDashboardStalePrompt | null =
    activeRow && isStale
      ? {
          tripId: activeRow.id,
          registrationNo: activeRow.vehicle.registrationNo,
          startedAt: activeRow.startedAt.toISOString(),
          hoursOpen: Math.floor((now.getTime() - activeRow.startedAt.getTime()) / (60 * 60 * 1000)),
        }
      : null;

  const km = kmRows[0];

  return {
    asOf: now.toISOString(),
    timeZone,
    driverName: ctx.user.name,
    activeTrip,
    staleTripPrompt,
    kmToday: {
      verifiedKm: Number(km?.todayVerifiedKm ?? 0n),
      unverifiedKm: Number(km?.todayUnverifiedKm ?? 0n),
      unresolvedCount: Number(km?.todayUnresolvedCount ?? 0n),
      unresolvedUpperBoundKm: Number(km?.todayUnresolvedUpperBoundKm ?? 0n),
    },
    kmThisMonth: {
      verifiedKm: Number(km?.monthVerifiedKm ?? 0n),
      unverifiedKm: Number(km?.monthUnverifiedKm ?? 0n),
      unresolvedCount: Number(km?.monthUnresolvedCount ?? 0n),
      unresolvedUpperBoundKm: Number(km?.monthUnresolvedUpperBoundKm ?? 0n),
    },
    recentTrips: recentTripRows.map((t) => ({
      id: t.id,
      vehicleId: t.vehicle.id,
      registrationNo: t.vehicle.registrationNo,
      vehicleName: t.vehicle.name,
      startedAt: t.startedAt.toISOString(),
      endedAt: t.endedAt ? t.endedAt.toISOString() : null,
      startKm: t.startKm,
      endKm: t.endKm,
      distanceKm: t.distanceKm,
      isVerified: t.isVerified,
      reviewStatus: t.reviewStatus,
      closureType: t.closureType,
    })),
    recentFuel: recentFuelRows.map((f) => ({
      id: f.id,
      vehicleId: f.vehicle.id,
      registrationNo: f.vehicle.registrationNo,
      filledAt: f.filledAt.toISOString(),
      odometerKm: f.odometerKm,
      litres: f.litres.toFixed(2),
      totalAmount: f.expense.amount.toFixed(2),
    })),
  };
}
