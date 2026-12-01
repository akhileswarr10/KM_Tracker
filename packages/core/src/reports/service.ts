import { Prisma, type PrismaClient } from "@vkm/db";
import { requireAdmin, type ServiceContext } from "../auth";
import { getConfig } from "../config";
import { parseDateRangeEndUtc, parseDateRangeStartUtc } from "../timezone";

export interface ReportDateRangeInput {
  from?: string | undefined;
  to?: string | undefined;
}

export interface VehicleReportInput extends ReportDateRangeInput {
  vehicleId?: string | undefined;
}

export interface DriverReportInput extends ReportDateRangeInput {
  driverId?: string | undefined;
}

export interface DailyReportInput extends ReportDateRangeInput {
  groupBy?: "day" | "week" | "month" | undefined;
}

export interface ExpenseReportInput extends ReportDateRangeInput {
  groupBy?: "category" | "month" | "vehicle" | undefined;
}

export interface DistanceBuckets {
  tripCount: number;
  verifiedKm: number;
  unverifiedKm: number;
  unresolvedCount: number;
  unresolvedUpperBoundKm: number;
}

export interface VehicleReportRow extends DistanceBuckets {
  vehicleId: string;
  registrationNo: string;
  name: string;
  expenseTotal: string;
}

export interface DriverReportRow extends DistanceBuckets {
  driverId: string;
  driverName: string;
  loginId: string;
}

export interface PeriodReportRow extends DistanceBuckets {
  period: string;
}

export interface ExpenseReportRow {
  key: string;
  label: string;
  count: number;
  totalAmount: string;
}

interface RawTripBucketRow {
  groupKey: string;
  tripCount: bigint;
  verifiedKm: bigint;
  unverifiedKm: bigint;
  unresolvedCount: bigint;
  unresolvedUpperBoundKm: bigint;
}

function emptyBuckets(): DistanceBuckets {
  return {
    tripCount: 0,
    verifiedKm: 0,
    unverifiedKm: 0,
    unresolvedCount: 0,
    unresolvedUpperBoundKm: 0,
  };
}

function addBuckets(acc: DistanceBuckets, row: DistanceBuckets): void {
  acc.tripCount += row.tripCount;
  acc.verifiedKm += row.verifiedKm;
  acc.unverifiedKm += row.unverifiedKm;
  acc.unresolvedCount += row.unresolvedCount;
  acc.unresolvedUpperBoundKm += row.unresolvedUpperBoundKm;
}

function buildTripDateWhereSql(input: ReportDateRangeInput, timeZone: string): Prisma.Sql {
  const clauses: Prisma.Sql[] = [];
  if (input.from) {
    const fromUtc = parseDateRangeStartUtc(input.from, timeZone);
    clauses.push(Prisma.sql`AND "startedAt" >= ${fromUtc}`);
  }
  if (input.to) {
    const toUtc = parseDateRangeEndUtc(input.to, timeZone);
    clauses.push(Prisma.sql`AND "startedAt" <= ${toUtc}`);
  }
  return clauses.length > 0 ? Prisma.join(clauses, " ") : Prisma.empty;
}

function toUtcDateOnly(yyyyMmDdOrIso: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDdOrIso.trim())) {
    return new Date(`${yyyyMmDdOrIso.trim()}T00:00:00.000Z`);
  }
  return new Date(`${new Date(yyyyMmDdOrIso).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

function mapRawRow(r: RawTripBucketRow): DistanceBuckets {
  return {
    tripCount: Number(r.tripCount),
    verifiedKm: Number(r.verifiedKm),
    unverifiedKm: Number(r.unverifiedKm),
    unresolvedCount: Number(r.unresolvedCount),
    unresolvedUpperBoundKm: Number(r.unresolvedUpperBoundKm),
  };
}

/**
 * CL-10 / TR-8: Vehicle-wise distance buckets and expense totals via parameterized SQL aggregates.
 */
export async function getVehicleReport(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: VehicleReportInput = {},
): Promise<{
  rows: VehicleReportRow[];
  totals: DistanceBuckets & { expenseTotal: string };
}> {
  requireAdmin(ctx);
  const timeZone = getConfig().APP_TIMEZONE;
  const dateSql = buildTripDateWhereSql(input, timeZone);
  const vehicleSql = input.vehicleId
    ? Prisma.sql`AND "vehicleId" = ${input.vehicleId}`
    : Prisma.empty;

  const tripAggs = await prisma.$queryRaw<RawTripBucketRow[]>`
    SELECT
      "vehicleId" AS "groupKey",
      COUNT(*)::bigint AS "tripCount",
      COALESCE(SUM("distanceKm") FILTER (WHERE "distanceKm" IS NOT NULL AND "isVerified" = true), 0)::bigint AS "verifiedKm",
      COALESCE(SUM("distanceKm") FILTER (WHERE "distanceKm" IS NOT NULL AND "isVerified" = false), 0)::bigint AS "unverifiedKm",
      COUNT(*) FILTER (WHERE "distanceKm" IS NULL)::bigint AS "unresolvedCount",
      COALESCE(SUM(GREATEST("endKmUpperBound" - "startKm", 0)) FILTER (WHERE "distanceKm" IS NULL AND "endKmUpperBound" IS NOT NULL), 0)::bigint AS "unresolvedUpperBoundKm"
    FROM "Trip"
    WHERE "voidedAt" IS NULL
      AND "status" = 'CLOSED'
      ${dateSql}
      ${vehicleSql}
    GROUP BY "vehicleId"
  `;

  const expenseDateFilter: Prisma.DateTimeFilter = {};
  if (input.from) expenseDateFilter.gte = toUtcDateOnly(input.from);
  if (input.to) expenseDateFilter.lte = toUtcDateOnly(input.to);

  const expenseAggs = await prisma.expense.groupBy({
    by: ["vehicleId"],
    where: {
      voidedAt: null,
      ...(input.vehicleId ? { vehicleId: input.vehicleId } : {}),
      ...(input.from || input.to ? { expenseDate: expenseDateFilter } : {}),
    },
    _sum: { amount: true },
  });

  const vehicles = await prisma.vehicle.findMany({
    where: input.vehicleId ? { id: input.vehicleId } : {},
    select: { id: true, registrationNo: true, name: true },
    orderBy: { registrationNo: "asc" },
  });

  const tripMap = new Map(tripAggs.map((r) => [r.groupKey, mapRawRow(r)]));
  const expMap = new Map(
    expenseAggs.map((e) => [e.vehicleId, e._sum.amount ?? new Prisma.Decimal(0)]),
  );

  const totals = { ...emptyBuckets(), expenseTotal: new Prisma.Decimal(0) };
  const rows: VehicleReportRow[] = vehicles.map((v) => {
    const buckets = tripMap.get(v.id) ?? emptyBuckets();
    const exp = expMap.get(v.id) ?? new Prisma.Decimal(0);
    addBuckets(totals, buckets);
    totals.expenseTotal = totals.expenseTotal.add(exp);
    return {
      vehicleId: v.id,
      registrationNo: v.registrationNo,
      name: v.name,
      ...buckets,
      expenseTotal: exp.toFixed(2),
    };
  });

  return {
    rows,
    totals: {
      tripCount: totals.tripCount,
      verifiedKm: totals.verifiedKm,
      unverifiedKm: totals.unverifiedKm,
      unresolvedCount: totals.unresolvedCount,
      unresolvedUpperBoundKm: totals.unresolvedUpperBoundKm,
      expenseTotal: totals.expenseTotal.toFixed(2),
    },
  };
}

/**
 * CL-10 / TR-8: Driver-wise distance buckets via parameterized SQL aggregates.
 */
export async function getDriverReport(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: DriverReportInput = {},
): Promise<{
  rows: DriverReportRow[];
  totals: DistanceBuckets;
}> {
  requireAdmin(ctx);
  const timeZone = getConfig().APP_TIMEZONE;
  const dateSql = buildTripDateWhereSql(input, timeZone);
  const driverSql = input.driverId
    ? Prisma.sql`AND "driverId" = ${input.driverId}`
    : Prisma.empty;

  const tripAggs = await prisma.$queryRaw<RawTripBucketRow[]>`
    SELECT
      "driverId" AS "groupKey",
      COUNT(*)::bigint AS "tripCount",
      COALESCE(SUM("distanceKm") FILTER (WHERE "distanceKm" IS NOT NULL AND "isVerified" = true), 0)::bigint AS "verifiedKm",
      COALESCE(SUM("distanceKm") FILTER (WHERE "distanceKm" IS NOT NULL AND "isVerified" = false), 0)::bigint AS "unverifiedKm",
      COUNT(*) FILTER (WHERE "distanceKm" IS NULL)::bigint AS "unresolvedCount",
      COALESCE(SUM(GREATEST("endKmUpperBound" - "startKm", 0)) FILTER (WHERE "distanceKm" IS NULL AND "endKmUpperBound" IS NOT NULL), 0)::bigint AS "unresolvedUpperBoundKm"
    FROM "Trip"
    WHERE "voidedAt" IS NULL
      AND "status" = 'CLOSED'
      ${dateSql}
      ${driverSql}
    GROUP BY "driverId"
  `;

  const drivers = await prisma.user.findMany({
    where: {
      role: "DRIVER",
      ...(input.driverId ? { id: input.driverId } : {}),
    },
    select: { id: true, name: true, loginId: true },
    orderBy: { name: "asc" },
  });

  const tripMap = new Map(tripAggs.map((r) => [r.groupKey, mapRawRow(r)]));
  const totals = emptyBuckets();

  const rows: DriverReportRow[] = drivers.map((d) => {
    const buckets = tripMap.get(d.id) ?? emptyBuckets();
    addBuckets(totals, buckets);
    return {
      driverId: d.id,
      driverName: d.name,
      loginId: d.loginId,
      ...buckets,
    };
  });

  return { rows, totals };
}

/**
 * CL-10 / TR-8: Period-wise (day, week, month in APP_TIMEZONE) distance buckets via parameterized SQL.
 */
export async function getDailyReport(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: DailyReportInput = {},
): Promise<{
  groupBy: "day" | "week" | "month";
  rows: PeriodReportRow[];
  totals: DistanceBuckets;
}> {
  requireAdmin(ctx);
  const timeZone = getConfig().APP_TIMEZONE;
  const groupBy = input.groupBy ?? "day";
  const dateSql = buildTripDateWhereSql(input, timeZone);
  const formatPattern = groupBy === "month" ? "YYYY-MM" : "YYYY-MM-DD";

  const tripAggs = await prisma.$queryRaw<RawTripBucketRow[]>`
    SELECT
      TO_CHAR(DATE_TRUNC(${groupBy}, "startedAt" AT TIME ZONE ${timeZone}), ${formatPattern}) AS "groupKey",
      COUNT(*)::bigint AS "tripCount",
      COALESCE(SUM("distanceKm") FILTER (WHERE "distanceKm" IS NOT NULL AND "isVerified" = true), 0)::bigint AS "verifiedKm",
      COALESCE(SUM("distanceKm") FILTER (WHERE "distanceKm" IS NOT NULL AND "isVerified" = false), 0)::bigint AS "unverifiedKm",
      COUNT(*) FILTER (WHERE "distanceKm" IS NULL)::bigint AS "unresolvedCount",
      COALESCE(SUM(GREATEST("endKmUpperBound" - "startKm", 0)) FILTER (WHERE "distanceKm" IS NULL AND "endKmUpperBound" IS NOT NULL), 0)::bigint AS "unresolvedUpperBoundKm"
    FROM "Trip"
    WHERE "voidedAt" IS NULL
      AND "status" = 'CLOSED'
      ${dateSql}
    GROUP BY 1
    ORDER BY 1 ASC
  `;

  const totals = emptyBuckets();
  const rows: PeriodReportRow[] = tripAggs.map((r) => {
    const buckets = mapRawRow(r);
    addBuckets(totals, buckets);
    return {
      period: r.groupKey,
      ...buckets,
    };
  });

  return { groupBy, rows, totals };
}

/**
 * EX-1 / EX-3: Expense report grouped by category, month, or vehicle.
 * Uses exact Decimal arithmetic and excludes voided expenses.
 */
export async function getExpenseReport(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: ExpenseReportInput = {},
): Promise<{
  groupBy: "category" | "month" | "vehicle";
  rows: ExpenseReportRow[];
  totalAmount: string;
  count: number;
}> {
  requireAdmin(ctx);
  const groupBy = input.groupBy ?? "category";

  const dateFilter: Prisma.DateTimeFilter = {};
  if (input.from) dateFilter.gte = toUtcDateOnly(input.from);
  if (input.to) dateFilter.lte = toUtcDateOnly(input.to);
  const where: Prisma.ExpenseWhereInput = {
    voidedAt: null,
    ...(input.from || input.to ? { expenseDate: dateFilter } : {}),
  };

  let totalAmount = new Prisma.Decimal(0);
  let totalCount = 0;

  if (groupBy === "category") {
    const grouped = await prisma.expense.groupBy({
      by: ["category"],
      where,
      _sum: { amount: true },
      _count: { _all: true },
      orderBy: { category: "asc" },
    });

    const rows: ExpenseReportRow[] = grouped.map((g) => {
      const amt = g._sum.amount ?? new Prisma.Decimal(0);
      totalAmount = totalAmount.add(amt);
      totalCount += g._count._all;
      return {
        key: g.category,
        label: g.category,
        count: g._count._all,
        totalAmount: amt.toFixed(2),
      };
    });

    return {
      groupBy,
      rows,
      totalAmount: totalAmount.toFixed(2),
      count: totalCount,
    };
  }

  if (groupBy === "vehicle") {
    const grouped = await prisma.expense.groupBy({
      by: ["vehicleId"],
      where,
      _sum: { amount: true },
      _count: { _all: true },
    });

    const vehicles = await prisma.vehicle.findMany({
      where: { id: { in: grouped.map((g) => g.vehicleId) } },
      select: { id: true, registrationNo: true, name: true },
    });
    const vMap = new Map(vehicles.map((v) => [v.id, `${v.registrationNo} (${v.name})`]));

    const rows: ExpenseReportRow[] = grouped
      .map((g) => {
        const amt = g._sum.amount ?? new Prisma.Decimal(0);
        totalAmount = totalAmount.add(amt);
        totalCount += g._count._all;
        return {
          key: g.vehicleId,
          label: vMap.get(g.vehicleId) ?? g.vehicleId,
          count: g._count._all,
          totalAmount: amt.toFixed(2),
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));

    return {
      groupBy,
      rows,
      totalAmount: totalAmount.toFixed(2),
      count: totalCount,
    };
  }

  // groupBy === "month"
  const clauses: Prisma.Sql[] = [];
  if (input.from) {
    clauses.push(Prisma.sql`AND "expenseDate" >= ${toUtcDateOnly(input.from)}`);
  }
  if (input.to) {
    clauses.push(Prisma.sql`AND "expenseDate" <= ${toUtcDateOnly(input.to)}`);
  }
  const dateSql = clauses.length > 0 ? Prisma.join(clauses, " ") : Prisma.empty;

  const monthRows = await prisma.$queryRaw<
    Array<{ period: string; count: bigint; totalAmount: Prisma.Decimal }>
  >`
    SELECT
      TO_CHAR(DATE_TRUNC('month', "expenseDate"), 'YYYY-MM') AS "period",
      COUNT(*)::bigint AS "count",
      COALESCE(SUM("amount"), 0)::numeric(12, 2) AS "totalAmount"
    FROM "Expense"
    WHERE "voidedAt" IS NULL
      ${dateSql}
    GROUP BY 1
    ORDER BY 1 ASC
  `;

  const rows: ExpenseReportRow[] = monthRows.map((r) => {
    const amt = new Prisma.Decimal(r.totalAmount);
    const cnt = Number(r.count);
    totalAmount = totalAmount.add(amt);
    totalCount += cnt;
    return {
      key: r.period,
      label: r.period,
      count: cnt,
      totalAmount: amt.toFixed(2),
    };
  });

  return {
    groupBy,
    rows,
    totalAmount: totalAmount.toFixed(2),
    count: totalCount,
  };
}
