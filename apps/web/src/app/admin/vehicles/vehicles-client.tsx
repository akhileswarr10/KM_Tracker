"use client";

import * as React from "react";
import Link from "next/link";
import { flexRender } from "@tanstack/react-table";
import {
  getCoreRowModel,
  useLegacyTable,
  type LegacyColumnDef,
} from "@tanstack/react-table/legacy";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
import { VehicleForm } from "./vehicle-form";
import {
  formatDisplayDate,
  getDaysRemainingInfo,
  type VehicleDto,
} from "./vehicle-types";

type SortColumn =
  | "registrationNo"
  | "name"
  | "currentOdometer"
  | "insuranceExpiry"
  | "pucExpiry"
  | "createdAt";

interface ListResponse {
  data: VehicleDto[];
  meta: {
    page: number;
    pageSize: number;
    total: number;
  };
}

function ExpiryCell({ iso }: { iso: string | null }) {
  const info = getDaysRemainingInfo(iso);
  return (
    <div className="flex flex-col leading-tight">
      <span className="text-14 text-ink">{formatDisplayDate(iso)}</span>
      <span
        className={
          info.tone === "expired"
            ? "text-13 font-medium text-brake"
            : info.tone === "soon"
              ? "text-13 font-medium text-ink"
              : "text-13 text-slate"
        }
      >
        {info.label}
      </span>
    </div>
  );
}

export function VehiclesClient() {
  const [vehicles, setVehicles] = React.useState<VehicleDto[]>([]);
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = React.useState(1);
  const pageSize = 20;
  const [q, setQ] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [sortBy, setSortBy] = React.useState<SortColumn>("createdAt");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("desc");
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);

  const loadVehicles = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sortBy,
        sortDir,
      });
      if (q.trim() !== "") {
        params.set("q", q.trim());
      }
      if (statusFilter !== "ALL") {
        params.set("status", statusFilter);
      }
      const response = await fetch(`/api/v1/vehicles?${params.toString()}`);
      if (!response.ok) {
        setError("Unable to load vehicles. Refresh the page to try again.");
        return;
      }
      const json = (await response.json()) as ListResponse;
      setVehicles(json.data);
      setTotal(json.meta.total);
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  }, [page, q, sortBy, sortDir, statusFilter]);

  React.useEffect(() => {
    void loadVehicles();
  }, [loadVehicles]);

  function toggleSort(column: SortColumn) {
    setPage(1);
    if (sortBy === column) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(column);
      setSortDir("asc");
    }
  }

  function sortIndicator(column: SortColumn): string {
    if (sortBy !== column) return "";
    return sortDir === "asc" ? " (asc)" : " (desc)";
  }

  const columns = React.useMemo<LegacyColumnDef<VehicleDto>[]>(
    () => [
      {
        id: "registrationNo",
        header: () => (
          <button
            type="button"
            onClick={() => toggleSort("registrationNo")}
            className="font-semibold text-slate hover:text-ink focus-visible:outline-2 focus-visible:outline-signboard"
          >
            Registration{sortIndicator("registrationNo")}
          </button>
        ),
        cell: ({ row }) => (
          <Link
            href={`/admin/vehicles/${row.original.id}`}
            className="font-condensed text-16 font-semibold text-signboard hover:underline focus-visible:outline-2 focus-visible:outline-signboard"
          >
            {row.original.registrationNo}
          </Link>
        ),
      },
      {
        id: "name",
        header: () => (
          <button
            type="button"
            onClick={() => toggleSort("name")}
            className="font-semibold text-slate hover:text-ink focus-visible:outline-2 focus-visible:outline-signboard"
          >
            Vehicle{sortIndicator("name")}
          </button>
        ),
        cell: ({ row }) => (
          <div className="flex flex-col leading-tight">
            <span className="font-medium text-ink">{row.original.name}</span>
            <span className="text-13 text-slate">
              {row.original.brand} {row.original.model}
            </span>
          </div>
        ),
      },
      {
        id: "type",
        header: "Type and fuel",
        cell: ({ row }) => (
          <span className="text-14 text-ink">
            {row.original.type} / {row.original.fuelType}
          </span>
        ),
      },
      {
        id: "currentOdometer",
        header: () => (
          <div className="text-right">
            <button
              type="button"
              onClick={() => toggleSort("currentOdometer")}
              className="font-semibold text-slate hover:text-ink focus-visible:outline-2 focus-visible:outline-signboard"
            >
              Odometer (km){sortIndicator("currentOdometer")}
            </button>
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right font-condensed text-16 font-semibold tabular-nums text-ink">
            {row.original.currentOdometer.toLocaleString("en-IN")}
          </div>
        ),
      },
      {
        id: "insuranceExpiry",
        header: () => (
          <button
            type="button"
            onClick={() => toggleSort("insuranceExpiry")}
            className="font-semibold text-slate hover:text-ink focus-visible:outline-2 focus-visible:outline-signboard"
          >
            Insurance{sortIndicator("insuranceExpiry")}
          </button>
        ),
        cell: ({ row }) => <ExpiryCell iso={row.original.insuranceExpiry} />,
      },
      {
        id: "pucExpiry",
        header: () => (
          <button
            type="button"
            onClick={() => toggleSort("pucExpiry")}
            className="font-semibold text-slate hover:text-ink focus-visible:outline-2 focus-visible:outline-signboard"
          >
            PUC{sortIndicator("pucExpiry")}
          </button>
        ),
        cell: ({ row }) => <ExpiryCell iso={row.original.pucExpiry} />,
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) =>
          row.original.status === "ACTIVE" ? (
            <StatusTag variant="verified">
              {row.original.inUse ? "On trip" : "Active"}
            </StatusTag>
          ) : (
            <StatusTag variant="pending">Inactive</StatusTag>
          ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sortBy, sortDir],
  );

  const table = useLegacyTable({
    data: vehicles,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
  });

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="flex flex-col gap-4">
      {/* Single filter toolbar above the table */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-rule bg-sheet p-3">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="search"
            aria-label="Search vehicles"
            placeholder="Search registration, name or model"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            className="w-64"
          />
          <Select
            value={statusFilter}
            onValueChange={(value) => {
              setPage(1);
              setStatusFilter(value as "ALL" | "ACTIVE" | "INACTIVE");
            }}
          >
            <SelectTrigger aria-label="Filter by status" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All statuses</SelectItem>
              <SelectItem value="ACTIVE">Active</SelectItem>
              <SelectItem value="INACTIVE">Inactive</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button type="button">Add vehicle</Button>
          </DialogTrigger>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>Add vehicle</DialogTitle>
              <DialogDescription>
                Enter the vehicle registration, odometer baseline, and document expiry dates.
              </DialogDescription>
            </DialogHeader>
            <VehicleForm
              mode="create"
              onCancel={() => setCreateOpen(false)}
              onSuccess={() => {
                setCreateOpen(false);
                void loadVehicles();
              }}
            />
          </DialogContent>
        </Dialog>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-panel border border-brake bg-sheet px-4 py-3 text-14 font-medium text-brake"
        >
          {error}
        </div>
      )}

      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id}>
              {headerGroup.headers.map((header) => (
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
          {isLoading ? (
            <TableRow>
              <TableCell colSpan={columns.length} className="text-center text-slate py-6">
                Loading vehicles
              </TableCell>
            </TableRow>
          ) : table.getRowModel().rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={columns.length} className="text-center text-slate py-6">
                No vehicles match the current filter.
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

      {/* Server-side pagination footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-rule bg-sheet px-4 py-2.5 text-14 text-slate">
        <div>
          Page {page} of {totalPages} ({total} {total === 1 ? "vehicle" : "vehicles"})
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={page <= 1 || isLoading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={page >= totalPages || isLoading}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
