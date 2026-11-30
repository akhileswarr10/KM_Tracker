"use client";

import * as React from "react";
import type { FuelRecordDto } from "@vkm/validators";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatInr } from "@/lib/format-money";
import { AdminExpensesClient } from "./admin-expenses-client";

interface VehicleOption {
  id: string;
  registrationNo: string;
  name: string;
  currentOdometer: number;
}

function formatDateTimeIst(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function toDatetimeLocalValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  const offsetMs = d.getTimezoneOffset() * 60 * 1000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function AdminFuelAndExpensesClient() {
  const [items, setItems] = React.useState<FuelRecordDto[]>([]);
  const [vehicles, setVehicles] = React.useState<VehicleOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Filters
  const [filterVehicleId, setFilterVehicleId] = React.useState<string>("ALL");
  const [filterFrom, setFilterFrom] = React.useState<string>("");
  const [filterTo, setFilterTo] = React.useState<string>("");
  const [includeVoided, setIncludeVoided] = React.useState<boolean>(false);

  // Create/Edit dialog
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<FuelRecordDto | null>(null);
  const [formVehicleId, setFormVehicleId] = React.useState<string>("");
  const [formOdometerKm, setFormOdometerKm] = React.useState<string>("");
  const [formFilledAt, setFormFilledAt] = React.useState<string>(() => toDatetimeLocalValue());
  const [formLitres, setFormLitres] = React.useState<string>("");
  const [formPrice, setFormPrice] = React.useState<string>("");
  const [formTotal, setFormTotal] = React.useState<string>("");
  const [formTankType, setFormTankType] = React.useState<"FULL" | "PARTIAL">("FULL");
  const [formAtReserve, setFormAtReserve] = React.useState<boolean>(false);
  const [formKmOnReserve, setFormKmOnReserve] = React.useState<string>("");
  const [formNotes, setFormNotes] = React.useState<string>("");
  const [submitting, setSubmitting] = React.useState(false);

  // Void dialog
  const [voidTarget, setVoidTarget] = React.useState<FuelRecordDto | null>(null);
  const [voidReason, setVoidReason] = React.useState<string>("");

  const loadFuelRecords = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pageSize: "100" });
      if (filterVehicleId !== "ALL") params.set("vehicleId", filterVehicleId);
      if (filterFrom) params.set("from", filterFrom);
      if (filterTo) params.set("to", filterTo);
      if (includeVoided) params.set("includeVoided", "true");

      const res = await fetch(`/api/v1/fuel?${params.toString()}`);
      const json = (await res.json()) as {
        data?: FuelRecordDto[];
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Could not load fuel records.");
        return;
      }
      setItems(json.data);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, [filterVehicleId, filterFrom, filterTo, includeVoided]);

  React.useEffect(() => {
    async function loadVehicles() {
      try {
        const res = await fetch("/api/v1/vehicles?pageSize=100");
        const json = (await res.json()) as { data?: VehicleOption[] };
        if (res.ok && json.data) {
          setVehicles(json.data);
        }
      } catch {
        // Non-blocking
      }
    }
    void loadVehicles();
  }, []);

  React.useEffect(() => {
    void loadFuelRecords();
  }, [loadFuelRecords]);

  function openCreate() {
    setEditing(null);
    const first = vehicles[0];
    setFormVehicleId(first?.id ?? "");
    setFormOdometerKm(first ? String(first.currentOdometer) : "");
    setFormFilledAt(toDatetimeLocalValue());
    setFormLitres("");
    setFormPrice("");
    setFormTotal("");
    setFormTankType("FULL");
    setFormAtReserve(false);
    setFormKmOnReserve("");
    setFormNotes("");
    setError(null);
    setFormOpen(true);
  }

  function openEdit(rec: FuelRecordDto) {
    setEditing(rec);
    setFormVehicleId(rec.vehicleId);
    setFormOdometerKm(String(rec.odometerKm));
    setFormFilledAt(toDatetimeLocalValue(rec.filledAt));
    setFormLitres(rec.litres);
    setFormPrice(rec.pricePerLitre);
    setFormTotal(rec.totalAmount);
    setFormTankType(rec.tankType);
    setFormAtReserve(rec.atReserve);
    setFormKmOnReserve(rec.kmOnReserve !== null ? String(rec.kmOnReserve) : "");
    setFormNotes(rec.notes ?? "");
    setError(null);
    setFormOpen(true);
  }

  async function handleSaveFuel(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const filledAtIso = formFilledAt ? new Date(formFilledAt).toISOString() : undefined;
      const payload = {
        vehicleId: formVehicleId,
        odometerKm: Number(formOdometerKm),
        filledAt: filledAtIso,
        litres: formLitres.trim() || undefined,
        pricePerLitre: formPrice.trim() || undefined,
        totalAmount: formTotal.trim() || undefined,
        tankType: formTankType,
        atReserve: formAtReserve,
        kmOnReserve: formAtReserve && formKmOnReserve.trim() ? Number(formKmOnReserve.trim()) : null,
        notes: formNotes.trim() || undefined,
      };

      const res = editing
        ? await fetch(`/api/v1/fuel/${editing.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch("/api/v1/fuel", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": crypto.randomUUID(),
            },
            body: JSON.stringify(payload),
          });

      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not save fuel record.");
        return;
      }

      setFormOpen(false);
      await loadFuelRecords();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoidFuel(e: React.FormEvent) {
    e.preventDefault();
    if (!voidTarget || submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/v1/fuel/${voidTarget.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not void fuel record.");
        return;
      }
      setVoidTarget(null);
      setVoidReason("");
      await loadFuelRecords();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Tabs defaultValue="fuel" className="space-y-4">
      <TabsList>
        <TabsTrigger value="fuel">Fuel records</TabsTrigger>
        <TabsTrigger value="expenses">Expenses</TabsTrigger>
      </TabsList>

      <TabsContent value="fuel" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-panel border border-rule bg-sheet p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-48">
              <Field id="fuel-filter-vehicle" label="Vehicle">
                <Select value={filterVehicleId} onValueChange={setFilterVehicleId}>
                  <SelectTrigger id="fuel-filter-vehicle">
                    <SelectValue placeholder="All vehicles" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All vehicles</SelectItem>
                    {vehicles.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.registrationNo}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="w-36">
              <Field id="fuel-filter-from" label="From">
                <Input
                  id="fuel-filter-from"
                  type="date"
                  value={filterFrom}
                  onChange={(e) => setFilterFrom(e.target.value)}
                />
              </Field>
            </div>

            <div className="w-36">
              <Field id="fuel-filter-to" label="To">
                <Input
                  id="fuel-filter-to"
                  type="date"
                  value={filterTo}
                  onChange={(e) => setFilterTo(e.target.value)}
                />
              </Field>
            </div>

            <label className="flex h-10 items-center gap-2 text-14 text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={includeVoided}
                onChange={(e) => setIncludeVoided(e.target.checked)}
                className="h-4 w-4 accent-signboard"
              />
              Show voided
            </label>
          </div>

          <Button type="button" onClick={openCreate}>
            Log fuel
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
              <TableRow>
                <TableHead>Filled at</TableHead>
                <TableHead>Vehicle</TableHead>
                <TableHead>Driver</TableHead>
                <TableHead className="text-right">Odometer</TableHead>
                <TableHead className="text-right">Litres</TableHead>
                <TableHead className="text-right">Rate</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Tank</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center text-slate py-6">
                    Loading fuel records...
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center text-slate py-6">
                    No fuel records match these filters.
                  </TableCell>
                </TableRow>
              ) : (
                items.map((rec) => {
                  const isVoided = rec.voidedAt !== null;
                  return (
                    <TableRow key={rec.id} className={isVoided ? "opacity-60" : undefined}>
                      <TableCell className="tabular-nums whitespace-nowrap">
                        {formatDateTimeIst(rec.filledAt)}
                      </TableCell>
                      <TableCell className="font-medium whitespace-nowrap">
                        {rec.vehicle?.registrationNo ?? rec.vehicleId}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-slate">
                        {rec.recordedBy?.name ?? "—"}
                      </TableCell>
                      <TableCell className="text-right font-condensed text-16 font-semibold tabular-nums whitespace-nowrap">
                        {rec.odometerKm.toLocaleString("en-IN")} km
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap">
                        {rec.litres} L
                      </TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap text-slate">
                        {formatInr(rec.pricePerLitre)}
                      </TableCell>
                      <TableCell className="text-right font-condensed text-16 font-semibold tabular-nums whitespace-nowrap">
                        {formatInr(rec.totalAmount)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{rec.tankType === "FULL" ? "Full" : "Partial"}</span>
                          {rec.atReserve && <StatusTag variant="unverified">Reserve</StatusTag>}
                          {isVoided && <StatusTag variant="error">Voided</StatusTag>}
                        </div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {!isVoided && (
                          <div className="inline-flex gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => openEdit(rec)}
                            >
                              Edit
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setVoidTarget(rec);
                                setVoidReason("");
                              }}
                            >
                              Void
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        <Dialog open={formOpen} onOpenChange={setFormOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{editing ? "Edit fuel record" : "Log fuel record"}</DialogTitle>
              <DialogDescription>
                Admins may back-date the fill time between neighbouring odometer readings.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={(e) => void handleSaveFuel(e)} className="space-y-4">
              <Field id="admin-fuel-vehicle" label="Vehicle">
                <Select
                  value={formVehicleId}
                  onValueChange={setFormVehicleId}
                  disabled={Boolean(editing)}
                >
                  <SelectTrigger id="admin-fuel-vehicle">
                    <SelectValue placeholder="Select vehicle" />
                  </SelectTrigger>
                  <SelectContent>
                    {vehicles.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.registrationNo} — {v.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field id="admin-fuel-odometer" label="Odometer (km)">
                  <Input
                    id="admin-fuel-odometer"
                    type="number"
                    value={formOdometerKm}
                    onChange={(e) => setFormOdometerKm(e.target.value)}
                    required
                  />
                </Field>
                <Field id="admin-fuel-filled-at" label="Filled at">
                  <Input
                    id="admin-fuel-filled-at"
                    type="datetime-local"
                    value={formFilledAt}
                    onChange={(e) => setFormFilledAt(e.target.value)}
                    required
                  />
                </Field>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <Field id="admin-fuel-litres" label="Litres">
                  <Input
                    id="admin-fuel-litres"
                    type="text"
                    value={formLitres}
                    onChange={(e) => setFormLitres(e.target.value)}
                  />
                </Field>
                <Field id="admin-fuel-price" label="Price/L">
                  <Input
                    id="admin-fuel-price"
                    type="text"
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                  />
                </Field>
                <Field id="admin-fuel-total" label="Total INR">
                  <Input
                    id="admin-fuel-total"
                    type="text"
                    value={formTotal}
                    onChange={(e) => setFormTotal(e.target.value)}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field id="admin-fuel-tank" label="Tank type">
                  <Select
                    value={formTankType}
                    onValueChange={(v) => setFormTankType(v as "FULL" | "PARTIAL")}
                  >
                    <SelectTrigger id="admin-fuel-tank">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="FULL">Full</SelectItem>
                      <SelectItem value="PARTIAL">Partial</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>

                <Field id="admin-fuel-reserve-km" label="Km on reserve (optional)">
                  <Input
                    id="admin-fuel-reserve-km"
                    type="number"
                    value={formKmOnReserve}
                    onChange={(e) => setFormKmOnReserve(e.target.value)}
                    disabled={!formAtReserve}
                  />
                </Field>
              </div>

              <label className="flex items-center gap-2 text-14 text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={formAtReserve}
                  onChange={(e) => setFormAtReserve(e.target.checked)}
                  className="h-4 w-4 accent-signboard"
                />
                Filled when the reserve light came on
              </label>

              <Field id="admin-fuel-notes" label="Notes (optional)">
                <Textarea
                  id="admin-fuel-notes"
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                />
              </Field>

              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setFormOpen(false)}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting || !formVehicleId}>
                  {submitting ? "Saving" : "Save fuel record"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={voidTarget !== null} onOpenChange={(open) => !open && setVoidTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Void fuel record</DialogTitle>
              <DialogDescription>
                Voiding removes this fill-up and its linked FUEL expense from totals.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={(e) => void handleVoidFuel(e)} className="space-y-4">
              <Field id="fuel-void-reason" label="Reason">
                <Textarea
                  id="fuel-void-reason"
                  rows={2}
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  required
                />
              </Field>
              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setVoidTarget(null)}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="destructive" disabled={submitting || !voidReason.trim()}>
                  {submitting ? "Voiding" : "Void record"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </TabsContent>

      <TabsContent value="expenses">
        <AdminExpensesClient />
      </TabsContent>
    </Tabs>
  );
}
