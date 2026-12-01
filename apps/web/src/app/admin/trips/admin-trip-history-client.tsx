"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { flexRender } from "@tanstack/react-table";
import {
  getCoreRowModel,
  useLegacyTable,
  type LegacyColumnDef,
} from "@tanstack/react-table/legacy";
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
import { StatusTag } from "@/components/ui/status-tag";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface TripHistoryRow {
  id: string;
  startKm: number;
  endKm: number | null;
  distanceKm: number | null;
  startedAt: string;
  endedAt: string | null;
  status: "ACTIVE" | "CLOSED";
  closureType: string | null;
  isVerified: boolean;
  reviewStatus: "NONE" | "PENDING" | "RESOLVED";
  vehicle: { id: string; registrationNo: string; name: string };
  driver: { id: string; name: string; loginId: string };
}

interface FilterOption {
  id: string;
  label: string;
}

function formatIst(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function formatClosureType(type: string | null): string {
  switch (type) {
    case "DRIVER_LIVE":
      return "Live";
    case "DRIVER_LATE":
      return "Late";
    case "DRIVER_UNKNOWN":
      return "Unknown";
    case "NEXT_DRIVER":
      return "Next driver";
    case "ADMIN":
      return "Admin";
    default:
      return "—";
  }
}

export function AdminTripHistoryClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const vehicleId = searchParams.get("vehicleId") ?? "ALL";
  const driverId = searchParams.get("driverId") ?? "ALL";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const status = searchParams.get("status") ?? "ALL";
  const reviewStatus = searchParams.get("reviewStatus") ?? "ALL";
  const sort = searchParams.get("sort") ?? "startedAt_desc";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const pageSize = 20;

  const [rows, setRows] = React.useState<TripHistoryRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [vehicles, setVehicles] = React.useState<FilterOption[]>([]);
  const [drivers, setDrivers] = React.useState<FilterOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const updateParams = React.useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "" || v === "ALL") {
          next.delete(k);
        } else {
          next.set(k, v);
        }
      }
      if (!("page" in patch)) {
        next.delete("page");
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  React.useEffect(() => {
    async function loadOptions() {
      try {
        const [vRes, uRes] = await Promise.all([
          fetch("/api/v1/vehicles?pageSize=100"),
          fetch("/api/v1/users?role=DRIVER&pageSize=100"),
        ]);
        if (vRes.ok) {
          const vj = (await vRes.json()) as {
            data?: Array<{ id: string; registrationNo: string }>;
          };
          setVehicles((vj.data ?? []).map((v) => ({ id: v.id, label: v.registrationNo })));
        }
        if (uRes.ok) {
          const uj = (await uRes.json()) as { data?: Array<{ id: string; name: string }> };
          setDrivers((uj.data ?? []).map((u) => ({ id: u.id, label: u.name })));
        }
      } catch {
        // Non-blocking
      }
    }
    void loadOptions();
  }, []);

  React.useEffect(() => {
    let active = true;
    async function loadTrips() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (vehicleId !== "ALL") params.set("vehicleId", vehicleId);
        if (driverId !== "ALL") params.set("driverId", driverId);
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        if (status !== "ALL") params.set("status", status);
        if (reviewStatus !== "ALL") params.set("reviewStatus", reviewStatus);
        params.set("sort", sort);
        params.set("page", String(page));
        params.set("pageSize", String(pageSize));

        const res = await fetch(`/api/v1/trips?${params.toString()}`);
        const json = (await res.json()) as {
          data?: TripHistoryRow[];
          meta?: { total: number };
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load trips.");
          return;
        }
        setRows(json.data);
        setTotal(json.meta?.total ?? 0);
      } catch {
        if (active) setError("Could not reach the server.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadTrips();
    return () => {
      active = false;
    };
  }, [vehicleId, driverId, from, to, status, reviewStatus, sort, page]);

  const columns = React.useMemo<LegacyColumnDef<TripHistoryRow>[]>(
    () => [
      {
        id: "vehicle",
        header: "Vehicle",
        cell: ({ row }) => (
          <Link
            href={`/admin/trips/${row.original.id}`}
            className="font-medium text-signboard hover:underline whitespace-nowrap"
          >
            {row.original.vehicle.registrationNo}
          </Link>
        ),
      },
      {
        id: "driver",
        header: "Driver",
        cell: ({ row }) => (
          <span className="whitespace-nowrap">{row.original.driver.name}</span>
        ),
      },
      {
        id: "readings",
        header: () => <span className="block text-right">Readings (km)</span>,
        cell: ({ row }) => (
          <span className="block text-right tabular-nums whitespace-nowrap">
            {row.original.startKm.toLocaleString("en-IN")} &rarr;{" "}
            {row.original.endKm !== null
              ? row.original.endKm.toLocaleString("en-IN")
              : "—"}
          </span>
        ),
      },
      {
        id: "distance",
        header: () => <span className="block text-right">Distance</span>,
        cell: ({ row }) => (
          <span className="block text-right font-condensed text-16 font-semibold tabular-nums whitespace-nowrap">
            {row.original.distanceKm !== null
              ? `${row.original.distanceKm.toLocaleString("en-IN")} km`
              : "—"}
          </span>
        ),
      },
      {
        id: "times",
        header: "Times (IST)",
        cell: ({ row }) => (
          <span className="text-12 text-slate tabular-nums whitespace-nowrap">
            {formatIst(row.original.startedAt)} &rarr; {formatIst(row.original.endedAt)}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            {row.original.status === "ACTIVE" ? "Active" : "Closed"}
          </span>
        ),
      },
      {
        id: "closure",
        header: "Closure",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-slate">
            {formatClosureType(row.original.closureType)}
          </span>
        ),
      },
      {
        id: "verification",
        header: "Verification",
        cell: ({ row }) =>
          row.original.status === "ACTIVE" ? (
            <StatusTag variant="pending">Active</StatusTag>
          ) : row.original.isVerified ? (
            <StatusTag variant="verified">Verified</StatusTag>
          ) : (
            <StatusTag variant="unverified">Unverified</StatusTag>
          ),
      },
    ],
    [],
  );

  const table = useLegacyTable({
    data: rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
  });

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-panel border border-rule bg-sheet p-4">
        <div className="w-40">
          <Field id="trip-filter-vehicle" label="Vehicle">
            <Select
              value={vehicleId}
              onValueChange={(v) => updateParams({ vehicleId: v })}
            >
              <SelectTrigger id="trip-filter-vehicle">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All vehicles</SelectItem>
                {vehicles.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="w-40">
          <Field id="trip-filter-driver" label="Driver">
            <Select
              value={driverId}
              onValueChange={(v) => updateParams({ driverId: v })}
            >
              <SelectTrigger id="trip-filter-driver">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All drivers</SelectItem>
                {drivers.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="w-36">
          <Field id="trip-filter-from" label="From">
            <Input
              id="trip-filter-from"
              type="date"
              value={from}
              onChange={(e) => updateParams({ from: e.target.value })}
            />
          </Field>
        </div>

        <div className="w-36">
          <Field id="trip-filter-to" label="To">
            <Input
              id="trip-filter-to"
              type="date"
              value={to}
              onChange={(e) => updateParams({ to: e.target.value })}
            />
          </Field>
        </div>

        <div className="w-32">
          <Field id="trip-filter-status" label="Status">
            <Select value={status} onValueChange={(v) => updateParams({ status: v })}>
              <SelectTrigger id="trip-filter-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All</SelectItem>
                <SelectItem value="ACTIVE">Active</SelectItem>
                <SelectItem value="CLOSED">Closed</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="w-36">
          <Field id="trip-filter-review" label="Review">
            <Select
              value={reviewStatus}
              onValueChange={(v) => updateParams({ reviewStatus: v })}
            >
              <SelectTrigger id="trip-filter-review">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All</SelectItem>
                <SelectItem value="NONE">None</SelectItem>
                <SelectItem value="PENDING">Pending</SelectItem>
                <SelectItem value="RESOLVED">Resolved</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="w-40">
          <Field id="trip-filter-sort" label="Sort">
            <Select value={sort} onValueChange={(v) => updateParams({ sort: v })}>
              <SelectTrigger id="trip-filter-sort">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="startedAt_desc">Newest first</SelectItem>
                <SelectItem value="startedAt_asc">Oldest first</SelectItem>
                <SelectItem value="distanceKm_desc">Longest distance</SelectItem>
                <SelectItem value="distanceKm_asc">Shortest distance</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>

        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            const qs = searchParams.toString();
            window.location.href = qs
              ? `/api/v1/exports/trips.csv?${qs}`
              : "/api/v1/exports/trips.csv";
          }}
        >
          Export CSV
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-panel border border-brake bg-sheet p-3 text-14 text-brake">
          {error}
        </div>
      )}

      <div className="rounded-panel border border-rule bg-sheet overflow-x-auto">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="text-center text-slate py-6">
                  Loading trips...
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="text-center text-slate py-6">
                  No trips match these filters.
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between text-14 text-slate">
        <span className="tabular-nums">
          Page {page} of {totalPages} ({total.toLocaleString("en-IN")} trips)
        </span>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => updateParams({ page: String(page - 1) })}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => updateParams({ page: String(page + 1) })}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
