"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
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
import { VehicleForm } from "../vehicle-form";
import { AdminHandoversClient } from "../../maintenance/admin-handovers-client";
import { AdminMaintenanceClient } from "../../maintenance/admin-maintenance-client";
import {
  formatDisplayDate,
  getDaysRemainingInfo,
  type VehicleDetailDto,
} from "../vehicle-types";

interface MileageIntervalDto {
  method: "FULL_TO_FULL" | "RESERVE_TO_RESERVE";
  startAnchor: { odometerKm: number; filledAt: string };
  endAnchor: { odometerKm: number; filledAt: string };
  distanceKm: number;
  litres: number;
  mileageKmPerLitre: number;
  isApproximate: boolean;
  isImplausible: boolean;
}

interface VehicleMileageDto {
  vehicleId: string;
  configuredMethod: "FULL_TO_FULL" | "RESERVE_TO_RESERVE" | "AUTO";
  methodUsed: "FULL_TO_FULL" | "RESERVE_TO_RESERVE";
  runningMedian: number | null;
  intervals: MileageIntervalDto[];
}

interface VehicleDetailClientProps {
  vehicleId: string;
}

export function VehicleDetailClient({ vehicleId }: VehicleDetailClientProps) {
  const [vehicle, setVehicle] = React.useState<VehicleDetailDto | null>(null);
  const [mileage, setMileage] = React.useState<VehicleMileageDto | null>(null);
  const [isUpdatingMethod, setIsUpdatingMethod] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [isDeactivating, setIsDeactivating] = React.useState(false);

  const loadVehicle = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [vehicleRes, mileageRes] = await Promise.all([
        fetch(`/api/v1/vehicles/${vehicleId}`),
        fetch(`/api/v1/vehicles/${vehicleId}/mileage`),
      ]);
      if (!vehicleRes.ok) {
        setError("Vehicle not found or could not be loaded.");
        return;
      }
      const json = (await vehicleRes.json()) as { data: VehicleDetailDto };
      setVehicle(json.data);
      if (mileageRes.ok) {
        const mileageJson = (await mileageRes.json()) as { data: VehicleMileageDto };
        setMileage(mileageJson.data);
      }
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  }, [vehicleId]);

  async function handleMethodChange(nextMethod: "FULL_TO_FULL" | "RESERVE_TO_RESERVE" | "AUTO") {
    setIsUpdatingMethod(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/vehicles/${vehicleId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mileageMethod: nextMethod }),
      });
      if (!res.ok) {
        setActionError("Could not update mileage method.");
        return;
      }
      await loadVehicle();
    } catch {
      setActionError("Unable to reach the server.");
    } finally {
      setIsUpdatingMethod(false);
    }
  }

  React.useEffect(() => {
    void loadVehicle();
  }, [loadVehicle]);

  async function handleDeactivate() {
    setActionError(null);
    setIsDeactivating(true);
    try {
      const response = await fetch(`/api/v1/vehicles/${vehicleId}/deactivate`, {
        method: "POST",
      });
      const json = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setActionError(json.error?.message ?? "Could not deactivate this vehicle.");
        return;
      }
      await loadVehicle();
    } catch {
      setActionError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsDeactivating(false);
    }
  }

  if (isLoading) {
    return (
      <div className="rounded-panel border border-rule bg-sheet p-6 text-14 text-slate">
        Loading vehicle details
      </div>
    );
  }

  if (error || !vehicle) {
    return (
      <div className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-6">
        <p className="text-14 font-medium text-brake">{error ?? "Vehicle not found."}</p>
        <div>
          <Link href="/admin/vehicles" className="text-14 font-medium text-signboard hover:underline">
            Back to vehicles
          </Link>
        </div>
      </div>
    );
  }

  const insuranceInfo = getDaysRemainingInfo(vehicle.insuranceExpiry);
  const pucInfo = getDaysRemainingInfo(vehicle.pucExpiry);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <Link
          href="/admin/vehicles"
          className="text-14 font-medium text-signboard hover:underline focus-visible:outline-2 focus-visible:outline-signboard"
        >
          Back to vehicles
        </Link>
      </div>

      {/* Two-column detail layout: record on the left, history on the right */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-5 rounded-panel border border-rule bg-sheet p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-4">
            <div>
              <h2 className="font-condensed text-23 font-semibold text-ink">
                {vehicle.registrationNo}
              </h2>
              <p className="text-14 text-slate">
                {vehicle.name} ({vehicle.brand} {vehicle.model})
              </p>
            </div>
            <StatusTag
              variant={vehicle.status === "ACTIVE" ? "verified" : "pending"}
            >
              {vehicle.status === "ACTIVE" ? "Active" : "Inactive"}
            </StatusTag>
          </div>

          <dl className="grid grid-cols-1 gap-3 border-b border-rule pb-4 sm:grid-cols-3">
            <div>
              <dt className="text-13 text-slate">Current odometer</dt>
              <dd className="font-condensed text-23 font-semibold tabular-nums text-ink">
                {vehicle.currentOdometer.toLocaleString("en-IN")} km
              </dd>
            </div>
            <div>
              <dt className="text-13 text-slate">Insurance expiry</dt>
              <dd className="text-14 font-medium text-ink">
                {formatDisplayDate(vehicle.insuranceExpiry)}
              </dd>
              <dd
                className={
                  insuranceInfo.tone === "expired"
                    ? "text-13 font-medium text-brake"
                    : "text-13 text-slate"
                }
              >
                {insuranceInfo.label}
              </dd>
            </div>
            <div>
              <dt className="text-13 text-slate">PUC expiry</dt>
              <dd className="text-14 font-medium text-ink">
                {formatDisplayDate(vehicle.pucExpiry)}
              </dd>
              <dd
                className={
                  pucInfo.tone === "expired"
                    ? "text-13 font-medium text-brake"
                    : "text-13 text-slate"
                }
              >
                {pucInfo.label}
              </dd>
            </div>
          </dl>

          <VehicleForm
            mode="edit"
            initialVehicle={vehicle}
            onSuccess={() => {
              void loadVehicle();
            }}
          />

          {vehicle.status === "ACTIVE" && (
            <div className="flex flex-col gap-2 border-t border-rule pt-4">
              {actionError && (
                <p role="alert" className="text-13 font-medium text-brake">
                  {actionError}
                </p>
              )}
              <div className="flex items-center justify-between gap-3">
                <span className="text-13 text-slate">
                  Deactivating removes this vehicle from trip selection.
                </span>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isDeactivating}
                  onClick={handleDeactivate}
                >
                  {isDeactivating ? "Deactivating" : "Deactivate vehicle"}
                </Button>
              </div>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3">
            <div>
              <h2 className="font-condensed text-19 font-semibold text-ink">Mileage</h2>
              <p className="text-13 text-slate">
                Computed from fuel records only. Method used:{" "}
                <span className="font-medium text-ink">
                  {mileage?.methodUsed === "RESERVE_TO_RESERVE"
                    ? "Reserve-to-reserve"
                    : "Full-to-full"}
                </span>
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-12 text-slate">Running median</div>
                <div className="flex items-center justify-end gap-2">
                  <span className="font-condensed text-23 font-semibold tabular-nums text-ink">
                    {mileage?.runningMedian !== null && mileage?.runningMedian !== undefined
                      ? `${mileage.runningMedian.toFixed(2)} km/L`
                      : "—"}
                  </span>
                  {mileage &&
                    mileage.methodUsed === "RESERVE_TO_RESERVE" &&
                    mileage.intervals.some((i) => !i.isImplausible && i.isApproximate) && (
                      <StatusTag variant="unverified">Approximate</StatusTag>
                    )}
                </div>
              </div>

              <div className="w-48">
                <Select
                  value={mileage?.configuredMethod ?? vehicle.mileageMethod}
                  onValueChange={(v) =>
                    void handleMethodChange(v as "FULL_TO_FULL" | "RESERVE_TO_RESERVE" | "AUTO")
                  }
                  disabled={isUpdatingMethod}
                >
                  <SelectTrigger aria-label="Mileage calculation method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AUTO">Auto</SelectItem>
                    <SelectItem value="FULL_TO_FULL">Full-to-full</SelectItem>
                    <SelectItem value="RESERVE_TO_RESERVE">Reserve-to-reserve</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {!mileage || mileage.intervals.length === 0 ? (
            <p className="py-4 text-14 text-slate">
              Not enough fuel fill-ups to compute a mileage interval yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Range (km)</TableHead>
                    <TableHead className="text-right">Distance</TableHead>
                    <TableHead className="text-right">Litres</TableHead>
                    <TableHead className="text-right">Mileage</TableHead>
                    <TableHead>Flags</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {mileage.intervals.map((interval, idx) => (
                    <TableRow key={`${interval.startAnchor.odometerKm}-${interval.endAnchor.odometerKm}-${idx}`}>
                      <TableCell className="tabular-nums whitespace-nowrap">
                        {interval.startAnchor.odometerKm.toLocaleString("en-IN")} &rarr;{" "}
                        {interval.endAnchor.odometerKm.toLocaleString("en-IN")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap">
                        {interval.distanceKm.toLocaleString("en-IN")} km
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap">
                        {interval.litres.toFixed(2)} L
                      </TableCell>
                      <TableCell className="text-right font-condensed text-16 font-semibold tabular-nums whitespace-nowrap">
                        {interval.mileageKmPerLitre.toFixed(2)} km/L
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {interval.isApproximate && (
                            <StatusTag variant="unverified">Approximate</StatusTag>
                          )}
                          {interval.isImplausible && (
                            <StatusTag variant="error">Implausible</StatusTag>
                          )}
                          {!interval.isApproximate && !interval.isImplausible && (
                            <span className="text-12 text-slate">—</span>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-5 lg:col-span-2">
          <AdminMaintenanceClient fixedVehicleId={vehicle.id} />
        </section>

        <section className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-5 lg:col-span-2">
          <AdminHandoversClient fixedVehicleId={vehicle.id} />
        </section>

        <section className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-5">
          <div className="border-b border-rule pb-3">
            <h2 className="font-condensed text-19 font-semibold text-ink">History</h2>
            <p className="text-13 text-slate">
              Changes to this vehicle and its odometer readings.
            </p>
          </div>

          {vehicle.history.length === 0 ? (
            <p className="py-6 text-14 text-slate">
              No history recorded for this vehicle yet.
            </p>
          ) : (
            <ul className="divide-y divide-rule">
              {vehicle.history.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-14 font-medium text-ink">{entry.action}</span>
                    <span className="text-13 text-slate tabular-nums">
                      {new Date(entry.createdAt).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })}
                    </span>
                  </div>
                  {entry.reason && (
                    <span className="text-13 text-slate">{entry.reason}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
