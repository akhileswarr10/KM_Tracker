import { Prisma, type PrismaClient } from "@vkm/db";
import { requireAdmin, type ServiceContext } from "../auth";
import { getConfig } from "../config";
import { calculateVehicleMileage, type MileageFillInput } from "../mileage/engine";
import {
  endOfDayInTimeZoneUtc,
  getDateStringInTimeZone,
  startOfDayInTimeZoneUtc,
} from "../timezone";

export type DashboardExpenseCategory =
  | "FUEL"
  | "MAINTENANCE"
  | "REPAIRS"
  | "INSURANCE"
  | "PUC"
  | "TYRES"
  | "OTHER";

export interface AdminDashboardOnRoadItem {
  tripId: string;
  vehicleId: string;
  registrationNo: string;
  vehicleName: string;
  driverId: string;
  driverName: string;
  driverLoginId: string;
  startedAt: string;
  startKm: number;
  destination: string | null;
  isStale: boolean;
}

export interface AdminDashboardAttentionCounts {
  pendingReviews: number;
  staleTrips: number;
  openIssues: number;
  servicesDue: number;
  documentsExpiring: number;
}

export interface AdminDashboardDistanceBuckets {
  verifiedKm: number;
  unverifiedKm: number;
  unresolvedCount: number;
  unresolvedUpperBoundKm: number;
}

export interface AdminDashboardMonthlyKmRow extends AdminDashboardDistanceBuckets {
  month: string;
}

export interface AdminDashboardExpenseCategoryRow {
  category: DashboardExpenseCategory;
  count: number;
  totalAmount: string;
}

export interface AdminDashboardDto {
  asOf: string;
  timeZone: string;
  activeVehicleCount: number;
  onRoadNow: AdminDashboardOnRoadItem[];
  attention: AdminDashboardAttentionCounts;
  kmToday: AdminDashboardDistanceBuckets;
  kmThisMonth: AdminDashboardDistanceBuckets;
  expensesThisMonth: {
    totalAmount: string;
    count: number;
    byCategory: AdminDashboardExpenseCategoryRow[];
  };
  fleetMileageMedianKmPerLitre: number | null;
  monthlyKmSeries: AdminDashboardMonthlyKmRow[];
}

interface AttentionRow {
  activeVehicleCount: bigint;
  pendingReviews: bigint;
  staleTrips: bigint;
  openIssues: bigint;
  servicesDue: bigint;
  documentsExpiring: bigint;
}

interface TodayMonthKmRow {
  todayVerifiedKm: bigint;
  todayUnverifiedKm: bigint;
  todayUnresolvedCount: bigint;
  todayUnresolvedUpperBoundKm: bigint;
  monthVerifiedKm: bigint;
  monthUnverifiedKm: bigint;
  monthUnresolvedCount: bigint;
  monthUnresolvedUpperBoundKm: bigint;
}

interface RawMonthlyKmRow {
  monthKey: string;
  verifiedKm: bigint;
  unverifiedKm: bigint;
  unresolvedCount: bigint;
  unresolvedUpperBoundKm: bigint;
}

function addCalendarDays(yyyyMmDd: string, days: number): string {
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return dt.toISOString().slice(0, 10);
}

function toDateOnlyUtc(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T00:00:00.000Z`);
}

function getLastSixMonthsKeys(todayStr: string): {
  keys: string[];
  firstMonthStartDateStr: string;
  currentMonthStartDateStr: string;
  currentMonthEndDateStr: string;
} {
  const [yearStr, monthStr] = todayStr.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr); // 1-12

  const keys: string[] = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const dt = new Date(Date.UTC(year, month - 1 - offset, 1));
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    keys.push(`${y}-${m}`);
  }

  const firstMonthStartDateStr = `${keys[0]}-01`;
  const currentMonthStartDateStr = `${keys[keys.length - 1]}-01`;
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const currentMonthEndDateStr = `${keys[keys.length - 1]}-${String(lastDayOfMonth).padStart(2, "0")}`;

  return {
    keys,
    firstMonthStartDateStr,
    currentMonthStartDateStr,
    currentMonthEndDateStr,
  };
}

function computeMedian(sortedAsc: number[]): number | null {
  if (sortedAsc.length === 0) return null;
  const mid = Math.floor(sortedAsc.length / 2);
  if (sortedAsc.length % 2 === 1) {
    return Math.round(sortedAsc[mid]! * 100) / 100;
  }
  const avg = (sortedAsc[mid - 1]! + sortedAsc[mid]!) / 2;
  return Math.round(avg * 100) / 100;
}

/**
 * Admin dashboard ledger data.
 * Runs a fixed 6 queries regardless of fleet size (no N+1 per vehicle).
 * CL-10: Distance figures split into verified, unverified, and unresolved ("up to N km").
 */
export async function getAdminDashboard(
  prisma: PrismaClient,
  ctx: ServiceContext,
  now: Date = new Date(),
): Promise<AdminDashboardDto> {
  requireAdmin(ctx);

  const config = getConfig();
  const timeZone = config.APP_TIMEZONE;
  const todayStr = getDateStringInTimeZone(now, timeZone);
  const {
    keys: sixMonthKeys,
    firstMonthStartDateStr,
    currentMonthStartDateStr,
    currentMonthEndDateStr,
  } = getLastSixMonthsKeys(todayStr);

  const todayStartUtc = startOfDayInTimeZoneUtc(todayStr, timeZone);
  const todayEndUtc = endOfDayInTimeZoneUtc(todayStr, timeZone);
  const monthStartUtc = startOfDayInTimeZoneUtc(currentMonthStartDateStr, timeZone);
  const monthEndUtc = endOfDayInTimeZoneUtc(currentMonthEndDateStr, timeZone);
  const sixMonthsStartUtc = startOfDayInTimeZoneUtc(firstMonthStartDateStr, timeZone);

  const staleCutoffUtc = new Date(
    now.getTime() - config.STALE_TRIP_HOURS * 60 * 60 * 1000,
  );
  const serviceDueDateCutoff = toDateOnlyUtc(addCalendarDays(todayStr, 7));
  const maxExpiryAlertDays =
    config.EXPIRY_ALERT_DAYS.length > 0
      ? Math.max(...config.EXPIRY_ALERT_DAYS)
      : 30;
  const expiryCutoffDate = toDateOnlyUtc(
    addCalendarDays(todayStr, maxExpiryAlertDays),
  );

  const [
    onRoadRows,
    attentionRows,
    kmRows,
    expenseGroups,
    monthlyKmRows,
    fuelRows,
  ] = await Promise.all([
    // 1. On the road now (ACTIVE non-voided trips)
    prisma.trip.findMany({
      where: { status: "ACTIVE", voidedAt: null },
      select: {
        id: true,
        startedAt: true,
        startKm: true,
        destination: true,
        vehicle: {
          select: { id: true, registrationNo: true, name: true },
        },
        driver: {
          select: { id: true, name: true, loginId: true },
        },
      },
      orderBy: { startedAt: "asc" },
    }),

    // 2. Attention counts + active vehicle count in 1 SQL query
    prisma.$queryRaw<AttentionRow[]>`
      SELECT
        (SELECT COUNT(*)::bigint FROM "Vehicle" WHERE "status" = 'ACTIVE') AS "activeVehicleCount",
        (SELECT COUNT(*)::bigint FROM "Trip" WHERE "voidedAt" IS NULL AND "reviewStatus" = 'PENDING') AS "pendingReviews",
        (SELECT COUNT(*)::bigint FROM "Trip" WHERE "voidedAt" IS NULL AND "status" = 'ACTIVE' AND "startedAt" < ${staleCutoffUtc}) AS "staleTrips",
        (SELECT COUNT(*)::bigint FROM "VehicleIssue" WHERE "status" = 'OPEN') AS "openIssues",
        (
          SELECT COUNT(*)::bigint
          FROM (
            SELECT DISTINCT ON (m."vehicleId")
              m."vehicleId",
              m."nextServiceKm",
              m."nextServiceDate",
              v."currentOdometer"
            FROM "MaintenanceRecord" m
            INNER JOIN "Vehicle" v ON v."id" = m."vehicleId"
            WHERE m."voidedAt" IS NULL
              AND v."status" = 'ACTIVE'
            ORDER BY m."vehicleId", m."serviceDate" DESC, m."createdAt" DESC
          ) latest_maint
          WHERE (latest_maint."nextServiceKm" IS NOT NULL AND latest_maint."currentOdometer" >= latest_maint."nextServiceKm" - ${config.SERVICE_ALERT_KM})
             OR (latest_maint."nextServiceDate" IS NOT NULL AND latest_maint."nextServiceDate" <= ${serviceDueDateCutoff}::date)
        ) AS "servicesDue",
        (
          SELECT COUNT(*)::bigint
          FROM "Vehicle"
          WHERE "status" = 'ACTIVE'
            AND (
              ("insuranceExpiry" IS NOT NULL AND "insuranceExpiry" <= ${expiryCutoffDate}::date)
              OR ("pucExpiry" IS NOT NULL AND "pucExpiry" <= ${expiryCutoffDate}::date)
            )
        ) AS "documentsExpiring"
    `,

    // 3. Today & this month km buckets (CL-10) in 1 SQL query
    prisma.$queryRaw<TodayMonthKmRow[]>`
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
      WHERE "voidedAt" IS NULL
        AND "status" = 'CLOSED'
        AND "startedAt" >= ${monthStartUtc}
        AND "startedAt" <= ${monthEndUtc}
    `,

    // 4. Expenses this month by category (EX-3: exclude voided)
    prisma.expense.groupBy({
      by: ["category"],
      where: {
        voidedAt: null,
        expenseDate: {
          gte: toDateOnlyUtc(currentMonthStartDateStr),
          lte: toDateOnlyUtc(currentMonthEndDateStr),
        },
      },
      _sum: { amount: true },
      _count: { _all: true },
    }),

    // 5. Last 6 months km bar chart (CL-10) in 1 SQL query
    prisma.$queryRaw<RawMonthlyKmRow[]>`
      SELECT
        TO_CHAR(DATE_TRUNC('month', "startedAt" AT TIME ZONE ${timeZone}), 'YYYY-MM') AS "monthKey",
        COALESCE(SUM("distanceKm") FILTER (WHERE "distanceKm" IS NOT NULL AND "isVerified" = true), 0)::bigint AS "verifiedKm",
        COALESCE(SUM("distanceKm") FILTER (WHERE "distanceKm" IS NOT NULL AND "isVerified" = false), 0)::bigint AS "unverifiedKm",
        COUNT(*) FILTER (WHERE "distanceKm" IS NULL)::bigint AS "unresolvedCount",
        COALESCE(SUM(GREATEST("endKmUpperBound" - "startKm", 0)) FILTER (WHERE "distanceKm" IS NULL AND "endKmUpperBound" IS NOT NULL), 0)::bigint AS "unresolvedUpperBoundKm"
      FROM "Trip"
      WHERE "voidedAt" IS NULL
        AND "status" = 'CLOSED'
        AND "startedAt" >= ${sixMonthsStartUtc}
        AND "startedAt" <= ${monthEndUtc}
      GROUP BY 1
      ORDER BY 1 ASC
    `,

    // 6. All non-voided FuelRecords for active vehicles in 1 query (FU-8)
    prisma.fuelRecord.findMany({
      where: {
        voidedAt: null,
        vehicle: { status: "ACTIVE" },
      },
      select: {
        id: true,
        vehicleId: true,
        odometerKm: true,
        litres: true,
        tankType: true,
        atReserve: true,
        kmOnReserve: true,
        filledAt: true,
        vehicle: { select: { mileageMethod: true } },
      },
      orderBy: [{ vehicleId: "asc" }, { odometerKm: "asc" }, { filledAt: "asc" }],
    }),
  ]);

  const att = attentionRows[0];
  const km = kmRows[0];

  const kmToday: AdminDashboardDistanceBuckets = {
    verifiedKm: Number(km?.todayVerifiedKm ?? 0n),
    unverifiedKm: Number(km?.todayUnverifiedKm ?? 0n),
    unresolvedCount: Number(km?.todayUnresolvedCount ?? 0n),
    unresolvedUpperBoundKm: Number(km?.todayUnresolvedUpperBoundKm ?? 0n),
  };

  const kmThisMonth: AdminDashboardDistanceBuckets = {
    verifiedKm: Number(km?.monthVerifiedKm ?? 0n),
    unverifiedKm: Number(km?.monthUnverifiedKm ?? 0n),
    unresolvedCount: Number(km?.monthUnresolvedCount ?? 0n),
    unresolvedUpperBoundKm: Number(km?.monthUnresolvedUpperBoundKm ?? 0n),
  };

  let totalExpenseDecimal = new Prisma.Decimal(0);
  let totalExpenseCount = 0;
  const byCategory: AdminDashboardExpenseCategoryRow[] = expenseGroups
    .map((g) => {
      const amt = g._sum.amount ?? new Prisma.Decimal(0);
      totalExpenseDecimal = totalExpenseDecimal.add(amt);
      totalExpenseCount += g._count._all;
      return {
        category: g.category as DashboardExpenseCategory,
        count: g._count._all,
        totalAmount: amt.toFixed(2),
        _sortNum: Number(amt.toString()),
      };
    })
    .sort((a, b) => b._sortNum - a._sortNum)
    .map(({ category, count, totalAmount }) => ({
      category,
      count,
      totalAmount,
    }));

  const monthMap = new Map<string, RawMonthlyKmRow>();
  for (const r of monthlyKmRows) {
    monthMap.set(r.monthKey, r);
  }
  const monthlyKmSeries: AdminDashboardMonthlyKmRow[] = sixMonthKeys.map((month) => {
    const r = monthMap.get(month);
    return {
      month,
      verifiedKm: Number(r?.verifiedKm ?? 0n),
      unverifiedKm: Number(r?.unverifiedKm ?? 0n),
      unresolvedCount: Number(r?.unresolvedCount ?? 0n),
      unresolvedUpperBoundKm: Number(r?.unresolvedUpperBoundKm ?? 0n),
    };
  });

  // Group fuel rows by vehicleId in memory and compute per-vehicle running median (FU-6/FU-8)
  const fillsByVehicle = new Map<
    string,
    {
      method: "FULL_TO_FULL" | "RESERVE_TO_RESERVE" | "AUTO";
      fills: MileageFillInput[];
    }
  >();
  for (const f of fuelRows) {
    let entry = fillsByVehicle.get(f.vehicleId);
    if (!entry) {
      entry = {
        method: f.vehicle.mileageMethod,
        fills: [],
      };
      fillsByVehicle.set(f.vehicleId, entry);
    }
    entry.fills.push({
      id: f.id,
      odometerKm: f.odometerKm,
      litres: f.litres.toString(),
      tankType: f.tankType,
      atReserve: f.atReserve,
      kmOnReserve: f.kmOnReserve,
      filledAt: f.filledAt,
    });
  }

  const vehicleMedians: number[] = [];
  for (const { method, fills } of fillsByVehicle.values()) {
    const report = calculateVehicleMileage(fills, method, {
      plausibilityThreshold: config.MILEAGE_PLAUSIBILITY,
      reserveKmTolerance: config.RESERVE_KM_TOLERANCE,
    });
    if (report.runningMedian !== null) {
      vehicleMedians.push(report.runningMedian);
    }
  }
  vehicleMedians.sort((a, b) => a - b);

  return {
    asOf: now.toISOString(),
    timeZone,
    activeVehicleCount: Number(att?.activeVehicleCount ?? 0n),
    onRoadNow: onRoadRows.map((t) => ({
      tripId: t.id,
      vehicleId: t.vehicle.id,
      registrationNo: t.vehicle.registrationNo,
      vehicleName: t.vehicle.name,
      driverId: t.driver.id,
      driverName: t.driver.name,
      driverLoginId: t.driver.loginId,
      startedAt: t.startedAt.toISOString(),
      startKm: t.startKm,
      destination: t.destination,
      isStale: t.startedAt.getTime() < staleCutoffUtc.getTime(),
    })),
    attention: {
      pendingReviews: Number(att?.pendingReviews ?? 0n),
      staleTrips: Number(att?.staleTrips ?? 0n),
      openIssues: Number(att?.openIssues ?? 0n),
      servicesDue: Number(att?.servicesDue ?? 0n),
      documentsExpiring: Number(att?.documentsExpiring ?? 0n),
    },
    kmToday,
    kmThisMonth,
    expensesThisMonth: {
      totalAmount: totalExpenseDecimal.toFixed(2),
      count: totalExpenseCount,
      byCategory,
    },
    fleetMileageMedianKmPerLitre: computeMedian(vehicleMedians),
    monthlyKmSeries,
  };
}
