"use client";

import * as React from "react";
import type { AvailableVehicleDto, ExpenseDto, FuelRecordDto } from "@vkm/validators";
import { PhotoUploadField } from "@/components/attachments/photo-upload-field";
import { OdometerInput } from "@/components/odometer/odometer-input";
import { DriverShell } from "@/components/shells/driver-shell";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatInr } from "@/lib/format-money";

type FuelField = "litres" | "price" | "total";

const DRIVER_CATEGORIES = [
  { value: "FUEL", label: "Fuel" },
  { value: "OTHER", label: "Other" },
] as const;

function todayIstIso(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function parsePositiveDecimalScaled(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole = "0", frac = ""] = trimmed.split(".");
  const scaled = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
  return scaled > 0n ? scaled : null;
}

function formatScaled2(scaled: bigint): string {
  const whole = scaled / 100n;
  const frac = (scaled % 100n).toString().padStart(2, "0");
  return `${whole.toString()}.${frac}`;
}

function deriveThirdFuelField(
  changed: FuelField,
  nextVal: string,
  prev: { litres: string; price: string; total: string },
  lastTwo: FuelField[],
): { litres: string; price: string; total: string; lastTwo: FuelField[] } {
  const updated = { ...prev, [changed]: nextVal };
  const nextOrder = [changed, ...lastTwo.filter((f) => f !== changed)].slice(0, 2);

  if (nextOrder.length < 2) {
    return { ...updated, lastTwo: nextOrder };
  }

  const has = new Set(nextOrder);
  if (has.has("litres") && has.has("price")) {
    const l = parsePositiveDecimalScaled(updated.litres);
    const p = parsePositiveDecimalScaled(updated.price);
    if (l !== null && p !== null) {
      // (l * p) is scaled by 10^4 -> divide by 100 with half-up rounding
      const prod = l * p;
      const totalScaled = (prod + 50n) / 100n;
      updated.total = formatScaled2(totalScaled);
    }
  } else if (has.has("litres") && has.has("total")) {
    const l = parsePositiveDecimalScaled(updated.litres);
    const t = parsePositiveDecimalScaled(updated.total);
    if (l !== null && t !== null) {
      // (t / l) scaled by 100 -> (t * 100) / l with half-up rounding
      const num = t * 100n;
      const priceScaled = (num + l / 2n) / l;
      updated.price = formatScaled2(priceScaled);
    }
  } else if (has.has("price") && has.has("total")) {
    const p = parsePositiveDecimalScaled(updated.price);
    const t = parsePositiveDecimalScaled(updated.total);
    if (p !== null && t !== null) {
      const num = t * 100n;
      const litresScaled = (num + p / 2n) / p;
      updated.litres = formatScaled2(litresScaled);
    }
  }

  return { ...updated, lastTwo: nextOrder };
}

export function DriverFuelClient() {
  const [tab, setTab] = React.useState<"fuel" | "expense">("fuel");
  const [vehicles, setVehicles] = React.useState<AvailableVehicleDto[]>([]);
  const [fuelRecords, setFuelRecords] = React.useState<FuelRecordDto[]>([]);
  const [vehicleFilter, setVehicleFilter] = React.useState<string>("ALL");

  // Fuel form state
  const [fuelVehicleId, setFuelVehicleId] = React.useState<string>("");
  const [odometerKm, setOdometerKm] = React.useState<number | null>(null);
  const [litres, setLitres] = React.useState<string>("");
  const [pricePerLitre, setPricePerLitre] = React.useState<string>("");
  const [totalAmount, setTotalAmount] = React.useState<string>("");
  const [lastTwoFields, setLastTwoFields] = React.useState<FuelField[]>([]);
  const [tankType, setTankType] = React.useState<"FULL" | "PARTIAL">("FULL");
  const [atReserve, setAtReserve] = React.useState<boolean>(false);
  const [kmOnReserve, setKmOnReserve] = React.useState<string>("");
  const [fuelNotes, setFuelNotes] = React.useState<string>("");
  const [editingFuelId, setEditingFuelId] = React.useState<string | null>(null);
  const [savedFuel, setSavedFuel] = React.useState<FuelRecordDto | null>(null);

  // Expense form state (from 5.1)
  const [expVehicleId, setExpVehicleId] = React.useState<string>("");
  const [expCategory, setExpCategory] = React.useState<"FUEL" | "OTHER">("FUEL");
  const [expAmount, setExpAmount] = React.useState<string>("");
  const [expDate, setExpDate] = React.useState<string>(todayIstIso);
  const [expDescription, setExpDescription] = React.useState<string>("");
  const [expReceiptPhotoId, setExpReceiptPhotoId] = React.useState<string | null>(null);
  const [savedExpense, setSavedExpense] = React.useState<ExpenseDto | null>(null);

  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const inFlightRef = React.useRef(false);

  const selectedFuelVehicle = React.useMemo(
    () => vehicles.find((v) => v.id === fuelVehicleId) ?? null,
    [vehicles, fuelVehicleId],
  );

  const loadFuelHistory = React.useCallback(async () => {
    try {
      const params = new URLSearchParams({ pageSize: "20" });
      if (vehicleFilter !== "ALL") {
        params.set("vehicleId", vehicleFilter);
      }
      const res = await fetch(`/api/v1/fuel?${params.toString()}`);
      const json = (await res.json()) as { data?: FuelRecordDto[] };
      if (res.ok && json.data) {
        setFuelRecords(json.data);
      }
    } catch {
      // Non-blocking
    }
  }, [vehicleFilter]);

  React.useEffect(() => {
    async function loadVehicles() {
      try {
        const res = await fetch("/api/v1/vehicles/available");
        const json = (await res.json()) as { data?: AvailableVehicleDto[] };
        if (res.ok && json.data && json.data.length > 0) {
          setVehicles(json.data);
          setFuelVehicleId(json.data[0]!.id);
          setExpVehicleId(json.data[0]!.id);
          setOdometerKm(json.data[0]!.currentOdometer);
        }
      } catch {
        setError("Could not load vehicles. Check your connection and try again.");
      }
    }
    void loadVehicles();
  }, []);

  React.useEffect(() => {
    void loadFuelHistory();
  }, [loadFuelHistory]);

  function handleFuelQuantityChange(field: FuelField, value: string) {
    const derived = deriveThirdFuelField(
      field,
      value,
      { litres, price: pricePerLitre, total: totalAmount },
      lastTwoFields,
    );
    setLitres(derived.litres);
    setPricePerLitre(derived.price);
    setTotalAmount(derived.total);
    setLastTwoFields(derived.lastTwo);
  }

  function startEditFuel(record: FuelRecordDto) {
    setEditingFuelId(record.id);
    setFuelVehicleId(record.vehicleId);
    setOdometerKm(record.odometerKm);
    setLitres(record.litres);
    setPricePerLitre(record.pricePerLitre);
    setTotalAmount(record.totalAmount);
    setLastTwoFields(["litres", "price"]);
    setTankType(record.tankType);
    setAtReserve(record.atReserve);
    setKmOnReserve(record.kmOnReserve !== null ? String(record.kmOnReserve) : "");
    setFuelNotes(record.notes ?? "");
    setError(null);
    setSavedFuel(null);
    setTab("fuel");
  }

  function resetFuelForm() {
    setEditingFuelId(null);
    setLitres("");
    setPricePerLitre("");
    setTotalAmount("");
    setLastTwoFields([]);
    setTankType("FULL");
    setAtReserve(false);
    setKmOnReserve("");
    setFuelNotes("");
  }

  async function handleSubmitFuel() {
    if (inFlightRef.current) return;
    if (!fuelVehicleId || odometerKm === null) {
      setError("Select a vehicle and enter the odometer reading.");
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    setError(null);
    setSavedFuel(null);

    try {
      const payload = {
        vehicleId: fuelVehicleId,
        odometerKm,
        litres: litres.trim() || undefined,
        pricePerLitre: pricePerLitre.trim() || undefined,
        totalAmount: totalAmount.trim() || undefined,
        tankType,
        atReserve,
        kmOnReserve: atReserve && kmOnReserve.trim() ? Number(kmOnReserve.trim()) : null,
        notes: fuelNotes.trim() || undefined,
      };

      const res = editingFuelId
        ? await fetch(`/api/v1/fuel/${editingFuelId}`, {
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

      const json = (await res.json()) as {
        data?: FuelRecordDto;
        error?: { message?: string };
      };

      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Could not save fuel entry. Check the values and try again.");
        return;
      }

      setSavedFuel(json.data);
      resetFuelForm();
      await loadFuelHistory();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleSubmitExpense() {
    if (inFlightRef.current) return;
    if (!expVehicleId) {
      setError("Select a vehicle before saving the expense.");
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    setError(null);
    setSavedExpense(null);

    try {
      const res = await fetch("/api/v1/expenses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          vehicleId: expVehicleId,
          category: expCategory,
          amount: expAmount.trim(),
          expenseDate: expDate,
          description: expDescription.trim() || undefined,
        }),
      });

      const json = (await res.json()) as {
        data?: ExpenseDto;
        error?: { message?: string };
      };

      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Could not save expense. Check the amount and try again.");
        return;
      }

      if (expReceiptPhotoId) {
        await fetch(`/api/v1/attachments/${expReceiptPhotoId}/confirm`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            parentType: "expense",
            parentId: json.data.id,
          }),
        });
      }

      setSavedExpense(json.data);
      setExpAmount("");
      setExpDescription("");
      setExpReceiptPhotoId(null);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  const actionBar =
    tab === "fuel" ? (
      <div className="flex gap-3">
        {editingFuelId && (
          <Button
            type="button"
            variant="secondary"
            size="lg"
            disabled={submitting}
            onClick={resetFuelForm}
          >
            Cancel
          </Button>
        )}
        <Button
          type="button"
          size="lg"
          className="flex-1"
          disabled={submitting || !fuelVehicleId}
          onClick={() => void handleSubmitFuel()}
        >
          {submitting
            ? "Saving fuel"
            : editingFuelId
              ? "Update fuel entry"
              : "Log fuel fill-up"}
        </Button>
      </div>
    ) : (
      <Button
        type="button"
        size="lg"
        className="w-full"
        disabled={submitting || !expVehicleId}
        onClick={() => void handleSubmitExpense()}
      >
        {submitting ? "Saving expense" : "Save expense"}
      </Button>
    );

  return (
    <DriverShell title="Fuel" activeNav="fuel" actionBar={actionBar}>
      <div className="flex flex-col gap-4">
        {error && (
          <div role="alert" className="rounded-panel border border-brake bg-sheet p-3 text-14 text-brake">
            {error}
          </div>
        )}

        {savedFuel && (
          <div
            role="status"
            className="rounded-panel border border-signboard bg-sheet p-4 text-14 text-ink"
          >
            Fuel logged: {savedFuel.litres} L at {formatInr(savedFuel.totalAmount)} ({savedFuel.odometerKm.toLocaleString("en-IN")} km).
          </div>
        )}

        {savedExpense && (
          <div
            role="status"
            className="rounded-panel border border-signboard bg-sheet p-4 text-14 text-ink"
          >
            Expense recorded: {formatInr(savedExpense.amount)} ({savedExpense.category.toLowerCase()}).
          </div>
        )}

        <Tabs value={tab} onValueChange={(v) => setTab(v as "fuel" | "expense")}>
          <TabsList className="w-full">
            <TabsTrigger value="fuel" className="flex-1">
              Log fuel
            </TabsTrigger>
            <TabsTrigger value="expense" className="flex-1">
              Add expense
            </TabsTrigger>
          </TabsList>

          <TabsContent value="fuel" className="space-y-4">
            <section className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-4">
              <Field id="fuel-vehicle" label="Vehicle">
                <Select
                  value={fuelVehicleId}
                  onValueChange={(id) => {
                    setFuelVehicleId(id);
                    const found = vehicles.find((v) => v.id === id);
                    if (found && !editingFuelId) {
                      setOdometerKm(found.currentOdometer);
                    }
                  }}
                  disabled={Boolean(editingFuelId)}
                >
                  <SelectTrigger id="fuel-vehicle">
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

              <OdometerInput
                id="fuel-odometer"
                label="Odometer reading at pump (km)"
                lastReadingKm={selectedFuelVehicle?.currentOdometer ?? 0}
                value={odometerKm}
                onChange={setOdometerKm}
                disabled={submitting}
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field id="fuel-litres" label="Litres">
                  <Input
                    id="fuel-litres"
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 25.00"
                    value={litres}
                    onChange={(e) => handleFuelQuantityChange("litres", e.target.value)}
                    disabled={submitting}
                  />
                </Field>

                <Field id="fuel-price" label="Price / litre (INR)">
                  <Input
                    id="fuel-price"
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 94.50"
                    value={pricePerLitre}
                    onChange={(e) => handleFuelQuantityChange("price", e.target.value)}
                    disabled={submitting}
                  />
                </Field>

                <Field id="fuel-total" label="Total (INR)">
                  <Input
                    id="fuel-total"
                    type="text"
                    inputMode="decimal"
                    placeholder="Derived or entered"
                    value={totalAmount}
                    onChange={(e) => handleFuelQuantityChange("total", e.target.value)}
                    disabled={submitting}
                  />
                </Field>
              </div>
              <p className="text-12 text-slate">
                Enter any two of litres, price per litre, and total; the third is calculated automatically.
              </p>

              <Field id="fuel-tank-type" label="Tank fill">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={tankType === "FULL" ? "primary" : "secondary"}
                    onClick={() => setTankType("FULL")}
                    disabled={submitting}
                  >
                    Full
                  </Button>
                  <Button
                    type="button"
                    variant={tankType === "PARTIAL" ? "primary" : "secondary"}
                    onClick={() => setTankType("PARTIAL")}
                    disabled={submitting}
                  >
                    Partial
                  </Button>
                </div>
              </Field>

              <label className="flex items-start gap-3 rounded-control border border-rule p-3 text-14 text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={atReserve}
                  onChange={(e) => setAtReserve(e.target.checked)}
                  disabled={submitting}
                  className="mt-0.5 h-5 w-5 accent-signboard"
                />
                <span>Filled when the reserve light came on</span>
              </label>

              {atReserve && (
                <Field id="fuel-km-reserve" label="Km driven since the light came on (optional)">
                  <Input
                    id="fuel-km-reserve"
                    type="text"
                    inputMode="numeric"
                    placeholder="e.g. 12"
                    value={kmOnReserve}
                    onChange={(e) => setKmOnReserve(e.target.value.replace(/\D/g, ""))}
                    disabled={submitting}
                  />
                </Field>
              )}

              <Field id="fuel-notes" label="Notes (optional)">
                <Textarea
                  id="fuel-notes"
                  rows={2}
                  placeholder="Pump location or receipt note"
                  value={fuelNotes}
                  onChange={(e) => setFuelNotes(e.target.value)}
                  disabled={submitting}
                />
              </Field>
            </section>

            <section className="flex flex-col gap-3 rounded-panel border border-rule bg-sheet p-4">
              <div className="flex items-center justify-between gap-2 border-b border-rule pb-2">
                <h2 className="font-condensed text-19 font-semibold text-ink">
                  Recent fuel entries
                </h2>
                <Select value={vehicleFilter} onValueChange={setVehicleFilter}>
                  <SelectTrigger className="w-40" aria-label="Filter fuel entries by vehicle">
                    <SelectValue />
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
              </div>

              {fuelRecords.length === 0 ? (
                <p className="text-14 text-slate">No fuel entries logged yet.</p>
              ) : (
                <ul className="divide-y divide-rule">
                  {fuelRecords.map((rec) => {
                    const ageHours =
                      (Date.now() - new Date(rec.createdAt).getTime()) / (60 * 60 * 1000);
                    const canEdit = ageHours <= 24;
                    return (
                      <li key={rec.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-ink">
                              {rec.vehicle?.registrationNo ?? "Vehicle"}
                            </span>
                            <StatusTag variant="verified">{rec.tankType === "FULL" ? "Full" : "Partial"}</StatusTag>
                            {rec.atReserve && <StatusTag variant="unverified">Reserve</StatusTag>}
                          </div>
                          <p className="text-12 text-slate tabular-nums">
                            {rec.odometerKm.toLocaleString("en-IN")} km · {rec.litres} L · {formatInr(rec.totalAmount)}
                          </p>
                        </div>
                        {canEdit && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => startEditFuel(rec)}
                          >
                            Edit
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </TabsContent>

          <TabsContent value="expense">
            <section className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-4">
              <div className="border-b border-rule pb-3">
                <h2 className="font-condensed text-23 font-semibold text-ink">
                  Add expense
                </h2>
                <p className="text-14 text-slate">
                  Record fuel or other trip expenses in INR.
                </p>
              </div>

              <Field id="driver-expense-vehicle" label="Vehicle">
                <Select value={expVehicleId} onValueChange={setExpVehicleId}>
                  <SelectTrigger id="driver-expense-vehicle">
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

              <Field id="driver-expense-category" label="Category">
                <Select
                  value={expCategory}
                  onValueChange={(val) => setExpCategory(val as "FUEL" | "OTHER")}
                >
                  <SelectTrigger id="driver-expense-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DRIVER_CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field id="driver-expense-amount" label="Amount (INR)">
                <Input
                  id="driver-expense-amount"
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 500.00"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  disabled={submitting}
                />
              </Field>

              <Field id="driver-expense-date" label="Date">
                <Input
                  id="driver-expense-date"
                  type="date"
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  disabled={submitting}
                />
              </Field>

              <Field id="driver-expense-description" label="Description (optional)">
                <Textarea
                  id="driver-expense-description"
                  rows={2}
                  placeholder="Pump name, toll plaza, or note"
                  value={expDescription}
                  onChange={(e) => setExpDescription(e.target.value)}
                  disabled={submitting}
                />
              </Field>

              <PhotoUploadField
                id="driver-expense-receipt"
                label="Receipt photo (optional)"
                kind="RECEIPT"
                allowPdf
                value={expReceiptPhotoId}
                onChange={setExpReceiptPhotoId}
                disabled={submitting}
              />
            </section>
          </TabsContent>
        </Tabs>
      </div>
    </DriverShell>
  );
}
