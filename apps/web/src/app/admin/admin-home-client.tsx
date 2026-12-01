"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { colors } from "@vkm/tokens";
import type { AdminDashboardDto } from "@vkm/validators";
import { StatusTag } from "@/components/ui/status-tag";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatInr } from "@/lib/format-money";

const CATEGORY_LABELS: Record<string, string> = {
  FUEL: "Fuel",
  MAINTENANCE: "Maintenance",
  REPAIRS: "Repairs",
  INSURANCE: "Insurance",
  PUC: "PUC",
  TYRES: "Tyres",
  OTHER: "Other",
};

function formatIstDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatMonthLabel(yyyyMm: string): string {
  const [y, m] = yyyyMm.split("-").map(Number);
  if (!y || !m) return yyyyMm;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    month: "short",
    year: "2-digit",
  });
}

function formatUnresolved(count: number, upperKm: number): string {
  if (count === 0) return "0 unresolved";
  return `${count} unresolved (up to ${upperKm.toLocaleString("en-IN")} km)`;
}

export function AdminHomeClient() {
  const [data, setData] = React.useState<AdminDashboardDto | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/v1/dashboard/admin");
        const json = (await res.json()) as {
          data?: AdminDashboardDto;
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load fleet ledger.");
          return;
        }
        setData(json.data);
      } catch {
        if (active) {
          setError("Could not reach the server.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  if (error) {
    return (
      <div role="alert" className="rounded-panel border border-brake bg-sheet p-4 text-14 text-brake">
        {error}
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="rounded-panel border border-rule bg-sheet p-6 text-14 text-slate">
        Loading fleet ledger...
      </div>
    );
  }

  const attentionRows = [
    {
      label: "Pending trip reviews",
      count: data.attention.pendingReviews,
      href: "/admin/trips?reviewStatus=PENDING",
      tag: "Unverified",
    },
    {
      label: "Stale active trips",
      count: data.attention.staleTrips,
      href: "/admin/trips?status=ACTIVE",
      tag: "Action needed",
    },
    {
      label: "Open vehicle issues",
      count: data.attention.openIssues,
      href: "/admin/maintenance",
      tag: "Open",
    },
    {
      label: "Services due soon",
      count: data.attention.servicesDue,
      href: "/admin/maintenance",
      tag: "Due soon",
    },
    {
      label: "Documents expiring",
      count: data.attention.documentsExpiring,
      href: "/admin/vehicles",
      tag: "Expiring",
    },
  ];

  const hasMonthlyKm = data.monthlyKmSeries.some(
    (m) => m.verifiedKm > 0 || m.unverifiedKm > 0,
  );
  const monthlyChartData = data.monthlyKmSeries.map((m) => ({
    monthLabel: formatMonthLabel(m.month),
    verifiedKm: m.verifiedKm,
    unverifiedKm: m.unverifiedKm,
    totalKm: m.verifiedKm + m.unverifiedKm,
  }));

  const expenseChartData = data.expensesThisMonth.byCategory.map((row) => ({
    category: CATEGORY_LABELS[row.category] ?? row.category,
    amount: Number(row.totalAmount),
    formattedAmount: formatInr(row.totalAmount),
  }));

  return (
    <div className="space-y-6">
      {/* 1. On the road now (table first) */}
      <section className="rounded-panel border border-rule bg-sheet">
        <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-3">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            On the road now
          </h2>
          <span className="text-13 tabular-nums text-slate">
            {data.onRoadNow.length} active
          </span>
        </div>

        {data.onRoadNow.length === 0 ? (
          <div className="p-5 text-14 text-slate">
            {data.activeVehicleCount === 0 ? (
              <>
                No vehicles in the fleet yet.{" "}
                <Link href="/admin/vehicles" className="text-signboard underline">
                  Add a vehicle
                </Link>
              </>
            ) : (
              <>
                No vehicles are on the road right now.{" "}
                <Link href="/admin/trips" className="text-signboard underline">
                  View trip history
                </Link>
              </>
            )}
          </div>
        ) : (
          <div className="max-h-[380px] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vehicle</TableHead>
                  <TableHead>Driver</TableHead>
                  <TableHead>Out since (IST)</TableHead>
                  <TableHead className="text-right">Start reading</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.onRoadNow.map((trip) => (
                  <TableRow key={trip.tripId}>
                    <TableCell className="font-medium text-ink">
                      <Link href={`/admin/vehicles/${trip.vehicleId}`} className="hover:underline">
                        {trip.registrationNo}
                      </Link>
                      <span className="ml-2 text-13 font-normal text-slate">
                        {trip.vehicleName}
                      </span>
                    </TableCell>
                    <TableCell className="text-ink">{trip.driverName}</TableCell>
                    <TableCell className="tabular-nums text-slate">
                      {formatIstDateTime(trip.startedAt)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-ink">
                      {trip.startKm.toLocaleString("en-IN")} km
                    </TableCell>
                    <TableCell className="text-slate">
                      {trip.destination ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Link href={`/admin/trips/${trip.tripId}`}>
                        {trip.isStale ? (
                          <StatusTag variant="unverified">Stale</StatusTag>
                        ) : (
                          <StatusTag variant="verified">Active</StatusTag>
                        )}
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {/* 2. Needs attention (ruled rows linking to filtered lists) */}
      <section className="rounded-panel border border-rule bg-sheet">
        <div className="border-b border-rule px-5 py-3">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            Needs attention
          </h2>
        </div>
        <ul className="divide-y divide-rule">
          {attentionRows.map((item) => (
            <li key={item.label}>
              <Link
                href={item.href}
                className="flex items-center justify-between gap-4 px-5 py-3 text-14 transition-colors hover:bg-chalk"
              >
                <span className="font-medium text-ink">{item.label}</span>
                <span className="flex items-center gap-3">
                  {item.count > 0 && (
                    <StatusTag variant="unverified">{item.tag}</StatusTag>
                  )}
                  <span className="min-w-[3ch] text-right font-condensed text-19 font-semibold tabular-nums text-ink">
                    {item.count.toLocaleString("en-IN")}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* 3. Summary figures (one plain ruled row) */}
      <section
        aria-label="Fleet summary figures"
        className="rounded-panel border border-rule bg-sheet"
      >
        <div className="grid divide-y divide-rule sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="p-5 space-y-1">
            <p className="text-13 font-medium text-slate">Today</p>
            <p className="font-condensed text-28 font-semibold tabular-nums text-ink">
              {data.kmToday.verifiedKm.toLocaleString("en-IN")} km
              <span className="ml-1.5 text-13 font-normal text-slate">verified</span>
            </p>
            <p className="text-13 tabular-nums text-slate">
              {data.kmToday.unverifiedKm.toLocaleString("en-IN")} km unverified,{" "}
              {formatUnresolved(
                data.kmToday.unresolvedCount,
                data.kmToday.unresolvedUpperBoundKm,
              )}
            </p>
          </div>

          <div className="p-5 space-y-1">
            <p className="text-13 font-medium text-slate">This month</p>
            <p className="font-condensed text-28 font-semibold tabular-nums text-ink">
              {data.kmThisMonth.verifiedKm.toLocaleString("en-IN")} km
              <span className="ml-1.5 text-13 font-normal text-slate">verified</span>
            </p>
            <p className="text-13 tabular-nums text-slate">
              {data.kmThisMonth.unverifiedKm.toLocaleString("en-IN")} km unverified,{" "}
              {formatUnresolved(
                data.kmThisMonth.unresolvedCount,
                data.kmThisMonth.unresolvedUpperBoundKm,
              )}
            </p>
          </div>

          <div className="p-5 space-y-1">
            <p className="text-13 font-medium text-slate">Expenses this month</p>
            <p className="font-condensed text-28 font-semibold tabular-nums text-ink">
              {formatInr(data.expensesThisMonth.totalAmount)}
            </p>
            <p className="text-13 tabular-nums text-slate">
              {data.expensesThisMonth.count.toLocaleString("en-IN")} recorded entries
            </p>
          </div>

          <div className="p-5 space-y-1">
            <p className="text-13 font-medium text-slate">Fleet mileage median</p>
            <p className="font-condensed text-28 font-semibold tabular-nums text-ink">
              {data.fleetMileageMedianKmPerLitre !== null
                ? `${data.fleetMileageMedianKmPerLitre.toFixed(2)} km/L`
                : "—"}
            </p>
            <p className="text-13 text-slate">
              From verified fuel intervals
            </p>
          </div>
        </div>
      </section>

      {/* 4. Charts: one monthly km bar chart + one sorted horizontal expense bar chart */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-panel border border-rule bg-sheet p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-condensed text-19 font-semibold text-ink">
              Monthly distance (km)
            </h2>
            <span className="text-13 text-slate">
              Green: verified, Yellow: unverified
            </span>
          </div>

          {!hasMonthlyKm ? (
            <p className="py-8 text-14 text-slate">
              No closed trips in the last 6 months.{" "}
              <Link href="/admin/trips" className="text-signboard underline">
                Open trips
              </Link>
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={monthlyChartData}
                  margin={{ top: 20, right: 12, left: 4, bottom: 4 }}
                >
                  <CartesianGrid stroke={colors.rule} vertical={false} />
                  <XAxis
                    dataKey="monthLabel"
                    tick={{ fill: colors.ink, fontSize: 12 }}
                    axisLine={{ stroke: colors.rule }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: colors.slate, fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip />
                  <Bar
                    dataKey="verifiedKm"
                    name="Verified km"
                    stackId="km"
                    fill={colors.signboard}
                  />
                  <Bar
                    dataKey="unverifiedKm"
                    name="Unverified km"
                    stackId="km"
                    fill={colors.milestone}
                  >
                    <LabelList
                      dataKey="totalKm"
                      position="top"
                      fill={colors.ink}
                      fontSize={11}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-panel border border-rule bg-sheet p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-condensed text-19 font-semibold text-ink">
              Expenses this month by category
            </h2>
            <Link href="/admin/expenses" className="text-13 text-signboard underline">
              View expenses
            </Link>
          </div>

          {expenseChartData.length === 0 ? (
            <p className="py-8 text-14 text-slate">
              No expenses recorded this month.{" "}
              <Link href="/admin/expenses" className="text-signboard underline">
                Record an expense
              </Link>
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={expenseChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 84, left: 16, bottom: 4 }}
                >
                  <CartesianGrid stroke={colors.rule} horizontal={false} />
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="category"
                    tick={{ fill: colors.ink, fontSize: 12 }}
                    axisLine={{ stroke: colors.rule }}
                    tickLine={false}
                    width={96}
                  />
                  <Tooltip
                    formatter={(value) => formatInr(Number(value ?? 0))}
                  />
                  <Bar
                    dataKey="amount"
                    name="Amount (INR)"
                    fill={colors.ink}
                    barSize={20}
                  >
                    <LabelList
                      dataKey="formattedAmount"
                      position="right"
                      fill={colors.ink}
                      fontSize={11}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
