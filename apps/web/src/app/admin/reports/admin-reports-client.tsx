"use client";

import * as React from "react";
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
import type {
  DistanceBucketsDto,
  DriverReportRowDto,
  ExpenseReportRowDto,
  PeriodReportRowDto,
  VehicleReportRowDto,
} from "@vkm/validators";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { exportReportPdf } from "@/lib/export-report-pdf";
import { formatInr } from "@/lib/format-money";

function formatIstDate(date: Date): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function formatUnresolved(count: number, upperKm: number): string {
  if (count === 0) return "0";
  return `${count} (up to ${upperKm.toLocaleString("en-IN")} km)`;
}

export function AdminReportsClient() {
  const [tab, setTab] = React.useState<"vehicles" | "drivers" | "daily" | "expenses">("vehicles");
  const [from, setFrom] = React.useState<string>("");
  const [to, setTo] = React.useState<string>("");
  const [dailyGroupBy, setDailyGroupBy] = React.useState<"day" | "week" | "month">("day");
  const [expenseGroupBy, setExpenseGroupBy] = React.useState<"category" | "month" | "vehicle">(
    "category",
  );

  const [vehicleReport, setVehicleReport] = React.useState<{
    rows: VehicleReportRowDto[];
    totals: DistanceBucketsDto & { expenseTotal: string };
  } | null>(null);
  const [driverReport, setDriverReport] = React.useState<{
    rows: DriverReportRowDto[];
    totals: DistanceBucketsDto;
  } | null>(null);
  const [dailyReport, setDailyReport] = React.useState<{
    rows: PeriodReportRowDto[];
    totals: DistanceBucketsDto;
  } | null>(null);
  const [expenseReport, setExpenseReport] = React.useState<{
    rows: ExpenseReportRowDto[];
    totalAmount: string;
    count: number;
  } | null>(null);

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadReports = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);

      if (tab === "vehicles") {
        const res = await fetch(`/api/v1/reports/vehicles?${qs.toString()}`);
        const json = (await res.json()) as {
          data?: {
            rows: VehicleReportRowDto[];
            totals: DistanceBucketsDto & { expenseTotal: string };
          };
          error?: { message?: string };
        };
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load vehicle report.");
          return;
        }
        setVehicleReport(json.data);
      } else if (tab === "drivers") {
        const res = await fetch(`/api/v1/reports/drivers?${qs.toString()}`);
        const json = (await res.json()) as {
          data?: { rows: DriverReportRowDto[]; totals: DistanceBucketsDto };
          error?: { message?: string };
        };
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load driver report.");
          return;
        }
        setDriverReport(json.data);
      } else if (tab === "daily") {
        qs.set("groupBy", dailyGroupBy);
        const res = await fetch(`/api/v1/reports/daily?${qs.toString()}`);
        const json = (await res.json()) as {
          data?: { rows: PeriodReportRowDto[]; totals: DistanceBucketsDto };
          error?: { message?: string };
        };
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load period report.");
          return;
        }
        setDailyReport(json.data);
      } else {
        qs.set("groupBy", expenseGroupBy);
        const res = await fetch(`/api/v1/reports/expenses?${qs.toString()}`);
        const json = (await res.json()) as {
          data?: { rows: ExpenseReportRowDto[]; totalAmount: string; count: number };
          error?: { message?: string };
        };
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load expense report.");
          return;
        }
        setExpenseReport(json.data);
      }
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, [tab, from, to, dailyGroupBy, expenseGroupBy]);

  React.useEffect(() => {
    void loadReports();
  }, [loadReports]);

  function applyPreset(preset: "today" | "month" | "clear") {
    if (preset === "clear") {
      setFrom("");
      setTo("");
      return;
    }
    const now = new Date();
    const today = formatIstDate(now);
    if (preset === "today") {
      setFrom(today);
      setTo(today);
      return;
    }
    setFrom(`${today.slice(0, 7)}-01`);
    setTo(today);
  }

  function handleExportPdf() {
    if (tab === "vehicles" && vehicleReport) {
      exportReportPdf({
        title: "Vehicle Distance & Expense Report",
        filename: "vehicle-report.pdf",
        from,
        to,
        buckets: vehicleReport.totals,
        headers: ["Vehicle", "Trips", "Verified km", "Unverified km", "Unresolved", "Expenses"],
        rows: vehicleReport.rows.map((r) => [
          `${r.registrationNo} (${r.name})`,
          r.tripCount,
          r.verifiedKm,
          r.unverifiedKm,
          formatUnresolved(r.unresolvedCount, r.unresolvedUpperBoundKm),
          formatInr(r.expenseTotal),
        ]),
        totalsRow: [
          "Totals",
          vehicleReport.totals.tripCount,
          vehicleReport.totals.verifiedKm,
          vehicleReport.totals.unverifiedKm,
          formatUnresolved(
            vehicleReport.totals.unresolvedCount,
            vehicleReport.totals.unresolvedUpperBoundKm,
          ),
          formatInr(vehicleReport.totals.expenseTotal),
        ],
      });
    } else if (tab === "drivers" && driverReport) {
      exportReportPdf({
        title: "Driver Distance Report",
        filename: "driver-report.pdf",
        from,
        to,
        buckets: driverReport.totals,
        headers: ["Driver", "Trips", "Verified km", "Unverified km", "Unresolved"],
        rows: driverReport.rows.map((r) => [
          r.driverName,
          r.tripCount,
          r.verifiedKm,
          r.unverifiedKm,
          formatUnresolved(r.unresolvedCount, r.unresolvedUpperBoundKm),
        ]),
        totalsRow: [
          "Totals",
          driverReport.totals.tripCount,
          driverReport.totals.verifiedKm,
          driverReport.totals.unverifiedKm,
          formatUnresolved(
            driverReport.totals.unresolvedCount,
            driverReport.totals.unresolvedUpperBoundKm,
          ),
        ],
      });
    } else if (tab === "daily" && dailyReport) {
      exportReportPdf({
        title: `Period Distance Report (${dailyGroupBy})`,
        filename: `period-report-${dailyGroupBy}.pdf`,
        from,
        to,
        buckets: dailyReport.totals,
        headers: ["Period", "Trips", "Verified km", "Unverified km", "Unresolved"],
        rows: dailyReport.rows.map((r) => [
          r.period,
          r.tripCount,
          r.verifiedKm,
          r.unverifiedKm,
          formatUnresolved(r.unresolvedCount, r.unresolvedUpperBoundKm),
        ]),
        totalsRow: [
          "Totals",
          dailyReport.totals.tripCount,
          dailyReport.totals.verifiedKm,
          dailyReport.totals.unverifiedKm,
          formatUnresolved(
            dailyReport.totals.unresolvedCount,
            dailyReport.totals.unresolvedUpperBoundKm,
          ),
        ],
      });
    } else if (tab === "expenses" && expenseReport) {
      exportReportPdf({
        title: `Expense Report (${expenseGroupBy})`,
        filename: `expense-report-${expenseGroupBy}.pdf`,
        from,
        to,
        headers: ["Group", "Entries", "Total (INR)"],
        rows: expenseReport.rows.map((r) => [r.label, r.count, formatInr(r.totalAmount)]),
        totalsRow: ["Totals", expenseReport.count, formatInr(expenseReport.totalAmount)],
      });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-panel border border-rule bg-sheet p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40">
            <Field id="report-from" label="From (IST)">
              <Input
                id="report-from"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>
          </div>
          <div className="w-40">
            <Field id="report-to" label="To (IST)">
              <Input
                id="report-to"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </Field>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => applyPreset("today")}>
            Today
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => applyPreset("month")}>
            This month
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => applyPreset("clear")}>
            All time
          </Button>
          <Button type="button" size="sm" onClick={handleExportPdf}>
            Export PDF
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-panel border border-brake bg-sheet p-3 text-14 text-brake">
          {error}
        </div>
      )}

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "vehicles" | "drivers" | "daily" | "expenses")}
        className="space-y-4"
      >
        <TabsList>
          <TabsTrigger value="vehicles">Vehicles</TabsTrigger>
          <TabsTrigger value="drivers">Drivers</TabsTrigger>
          <TabsTrigger value="daily">By period</TabsTrigger>
          <TabsTrigger value="expenses">Expenses</TabsTrigger>
        </TabsList>

        <TabsContent value="vehicles" className="space-y-4">
          {vehicleReport && vehicleReport.rows.length > 0 && (
            <div className="rounded-panel border border-rule bg-sheet p-4">
              <h3 className="font-condensed text-16 font-semibold text-ink mb-3">
                Distance by vehicle (km)
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={vehicleReport.rows} margin={{ top: 18, right: 16, left: 0, bottom: 4 }}>
                    <CartesianGrid stroke={colors.rule} vertical={false} />
                    <XAxis dataKey="registrationNo" stroke={colors.slate} fontSize={12} />
                    <YAxis stroke={colors.slate} fontSize={12} />
                    <Tooltip />
                    <Bar dataKey="verifiedKm" name="Verified km" stackId="km" fill={colors.signboard}>
                      <LabelList dataKey="verifiedKm" position="top" fontSize={11} fill={colors.ink} />
                    </Bar>
                    <Bar dataKey="unverifiedKm" name="Unverified km" stackId="km" fill={colors.milestone} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="rounded-panel border border-rule bg-sheet overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vehicle</TableHead>
                  <TableHead className="text-right">Trips</TableHead>
                  <TableHead className="text-right">Verified km</TableHead>
                  <TableHead className="text-right">Unverified km</TableHead>
                  <TableHead className="text-right">Unresolved</TableHead>
                  <TableHead className="text-right">Expenses</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && !vehicleReport ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-slate py-6">
                      Loading report...
                    </TableCell>
                  </TableRow>
                ) : !vehicleReport || vehicleReport.rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-slate py-6">
                      No vehicle data in this range.
                    </TableCell>
                  </TableRow>
                ) : (
                  <>
                    {vehicleReport.rows.map((r) => (
                      <TableRow key={r.vehicleId}>
                        <TableCell className="font-medium whitespace-nowrap">
                          {r.registrationNo} ({r.name})
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{r.tripCount}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {r.verifiedKm.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate">
                          {r.unverifiedKm.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate">
                          {formatUnresolved(r.unresolvedCount, r.unresolvedUpperBoundKm)}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatInr(r.expenseTotal)}
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="bg-chalk font-semibold border-t-2 border-rule">
                      <TableCell>Totals</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {vehicleReport.totals.tripCount}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {vehicleReport.totals.verifiedKm.toLocaleString("en-IN")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {vehicleReport.totals.unverifiedKm.toLocaleString("en-IN")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatUnresolved(
                          vehicleReport.totals.unresolvedCount,
                          vehicleReport.totals.unresolvedUpperBoundKm,
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatInr(vehicleReport.totals.expenseTotal)}
                      </TableCell>
                    </TableRow>
                  </>
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="drivers" className="space-y-4">
          {driverReport && driverReport.rows.length > 0 && (
            <div className="rounded-panel border border-rule bg-sheet p-4">
              <h3 className="font-condensed text-16 font-semibold text-ink mb-3">
                Distance by driver (km)
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={driverReport.rows} margin={{ top: 18, right: 16, left: 0, bottom: 4 }}>
                    <CartesianGrid stroke={colors.rule} vertical={false} />
                    <XAxis dataKey="driverName" stroke={colors.slate} fontSize={12} />
                    <YAxis stroke={colors.slate} fontSize={12} />
                    <Tooltip />
                    <Bar dataKey="verifiedKm" name="Verified km" stackId="km" fill={colors.signboard}>
                      <LabelList dataKey="verifiedKm" position="top" fontSize={11} fill={colors.ink} />
                    </Bar>
                    <Bar dataKey="unverifiedKm" name="Unverified km" stackId="km" fill={colors.milestone} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="rounded-panel border border-rule bg-sheet overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Driver</TableHead>
                  <TableHead className="text-right">Trips</TableHead>
                  <TableHead className="text-right">Verified km</TableHead>
                  <TableHead className="text-right">Unverified km</TableHead>
                  <TableHead className="text-right">Unresolved</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!driverReport || driverReport.rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-slate py-6">
                      No driver trips in this range.
                    </TableCell>
                  </TableRow>
                ) : (
                  <>
                    {driverReport.rows.map((r) => (
                      <TableRow key={r.driverId}>
                        <TableCell className="font-medium whitespace-nowrap">
                          {r.driverName}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{r.tripCount}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {r.verifiedKm.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate">
                          {r.unverifiedKm.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate">
                          {formatUnresolved(r.unresolvedCount, r.unresolvedUpperBoundKm)}
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="bg-chalk font-semibold border-t-2 border-rule">
                      <TableCell>Totals</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {driverReport.totals.tripCount}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {driverReport.totals.verifiedKm.toLocaleString("en-IN")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {driverReport.totals.unverifiedKm.toLocaleString("en-IN")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatUnresolved(
                          driverReport.totals.unresolvedCount,
                          driverReport.totals.unresolvedUpperBoundKm,
                        )}
                      </TableCell>
                    </TableRow>
                  </>
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="daily" className="space-y-4">
          <div className="flex items-center justify-between rounded-panel border border-rule bg-sheet p-4">
            <span className="text-14 font-medium text-ink">Group period by (IST)</span>
            <div className="w-40">
              <Select
                value={dailyGroupBy}
                onValueChange={(v) => setDailyGroupBy(v as "day" | "week" | "month")}
              >
                <SelectTrigger aria-label="Period grouping">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="day">Day</SelectItem>
                  <SelectItem value="week">Week</SelectItem>
                  <SelectItem value="month">Month</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {dailyReport && dailyReport.rows.length > 0 && (
            <div className="rounded-panel border border-rule bg-sheet p-4">
              <h3 className="font-condensed text-16 font-semibold text-ink mb-3">
                Distance by {dailyGroupBy} (km)
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyReport.rows} margin={{ top: 18, right: 16, left: 0, bottom: 4 }}>
                    <CartesianGrid stroke={colors.rule} vertical={false} />
                    <XAxis dataKey="period" stroke={colors.slate} fontSize={12} />
                    <YAxis stroke={colors.slate} fontSize={12} />
                    <Tooltip />
                    <Bar dataKey="verifiedKm" name="Verified km" stackId="km" fill={colors.signboard}>
                      <LabelList dataKey="verifiedKm" position="top" fontSize={11} fill={colors.ink} />
                    </Bar>
                    <Bar dataKey="unverifiedKm" name="Unverified km" stackId="km" fill={colors.milestone} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="rounded-panel border border-rule bg-sheet overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Trips</TableHead>
                  <TableHead className="text-right">Verified km</TableHead>
                  <TableHead className="text-right">Unverified km</TableHead>
                  <TableHead className="text-right">Unresolved</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!dailyReport || dailyReport.rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-slate py-6">
                      No trips in this range.
                    </TableCell>
                  </TableRow>
                ) : (
                  <>
                    {dailyReport.rows.map((r) => (
                      <TableRow key={r.period}>
                        <TableCell className="font-medium tabular-nums">{r.period}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.tripCount}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {r.verifiedKm.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate">
                          {r.unverifiedKm.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate">
                          {formatUnresolved(r.unresolvedCount, r.unresolvedUpperBoundKm)}
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="bg-chalk font-semibold border-t-2 border-rule">
                      <TableCell>Totals</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {dailyReport.totals.tripCount}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {dailyReport.totals.verifiedKm.toLocaleString("en-IN")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {dailyReport.totals.unverifiedKm.toLocaleString("en-IN")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatUnresolved(
                          dailyReport.totals.unresolvedCount,
                          dailyReport.totals.unresolvedUpperBoundKm,
                        )}
                      </TableCell>
                    </TableRow>
                  </>
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="expenses" className="space-y-4">
          <div className="flex items-center justify-between rounded-panel border border-rule bg-sheet p-4">
            <span className="text-14 font-medium text-ink">Group expenses by</span>
            <div className="w-40">
              <Select
                value={expenseGroupBy}
                onValueChange={(v) => setExpenseGroupBy(v as "category" | "month" | "vehicle")}
              >
                <SelectTrigger aria-label="Expense grouping">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="category">Category</SelectItem>
                  <SelectItem value="month">Month</SelectItem>
                  <SelectItem value="vehicle">Vehicle</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {expenseReport && expenseReport.rows.length > 0 && (
            <div className="rounded-panel border border-rule bg-sheet p-4">
              <h3 className="font-condensed text-16 font-semibold text-ink mb-3">
                Expenses by {expenseGroupBy} (INR)
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={expenseReport.rows.map((r) => ({
                      label: r.label,
                      amount: Number(r.totalAmount),
                    }))}
                    margin={{ top: 18, right: 16, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid stroke={colors.rule} vertical={false} />
                    <XAxis dataKey="label" stroke={colors.slate} fontSize={12} />
                    <YAxis stroke={colors.slate} fontSize={12} />
                    <Tooltip />
                    <Bar dataKey="amount" name="Amount (INR)" fill={colors.signboard}>
                      <LabelList dataKey="amount" position="top" fontSize={11} fill={colors.ink} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="rounded-panel border border-rule bg-sheet overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Group</TableHead>
                  <TableHead className="text-right">Entries</TableHead>
                  <TableHead className="text-right">Total (INR)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!expenseReport || expenseReport.rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center text-slate py-6">
                      No expenses in this range.
                    </TableCell>
                  </TableRow>
                ) : (
                  <>
                    {expenseReport.rows.map((r) => (
                      <TableRow key={r.key}>
                        <TableCell className="font-medium">{r.label}</TableCell>
                        <TableCell className="text-right tabular-nums">{r.count}</TableCell>
                        <TableCell className="text-right font-condensed text-16 font-semibold tabular-nums">
                          {formatInr(r.totalAmount)}
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="bg-chalk font-semibold border-t-2 border-rule">
                      <TableCell>Totals</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {expenseReport.count}
                      </TableCell>
                      <TableCell className="text-right font-condensed text-19 font-semibold tabular-nums">
                        {formatInr(expenseReport.totalAmount)}
                      </TableCell>
                    </TableRow>
                  </>
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
