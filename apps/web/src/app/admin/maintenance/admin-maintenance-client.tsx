"use client";

import * as React from "react";
import type { MaintenanceRecordDto } from "@vkm/validators";
import { PhotoUploadField } from "@/components/attachments/photo-upload-field";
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
import { Textarea } from "@/components/ui/textarea";
import { formatInr } from "@/lib/format-money";

interface VehicleOption {
  id: string;
  registrationNo: string;
  name: string;
  currentOdometer: number;
}

function todayIstIso(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function AdminMaintenanceClient({
  fixedVehicleId,
}: {
  fixedVehicleId?: string;
}) {
  const [items, setItems] = React.useState<MaintenanceRecordDto[]>([]);
  const [vehicles, setVehicles] = React.useState<VehicleOption[]>([]);
  const [filterVehicleId, setFilterVehicleId] = React.useState<string>(fixedVehicleId ?? "ALL");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Create/Edit dialog
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<MaintenanceRecordDto | null>(null);
  const [formVehicleId, setFormVehicleId] = React.useState<string>(fixedVehicleId ?? "");
  const [formType, setFormType] = React.useState<string>("");
  const [formServiceDate, setFormServiceDate] = React.useState<string>(todayIstIso);
  const [formOdometerKm, setFormOdometerKm] = React.useState<string>("");
  const [formCost, setFormCost] = React.useState<string>("");
  const [formExpenseCategory, setFormExpenseCategory] = React.useState<"MAINTENANCE" | "REPAIRS">(
    "MAINTENANCE",
  );
  const [formProvider, setFormProvider] = React.useState<string>("");
  const [formNextKm, setFormNextKm] = React.useState<string>("");
  const [formNextDate, setFormNextDate] = React.useState<string>("");
  const [formDescription, setFormDescription] = React.useState<string>("");
  const [formReceiptId, setFormReceiptId] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const loadRecords = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ pageSize: "100" });
      const effectiveVehicle = fixedVehicleId ?? (filterVehicleId !== "ALL" ? filterVehicleId : "");
      if (effectiveVehicle) params.set("vehicleId", effectiveVehicle);

      const res = await fetch(`/api/v1/maintenance?${params.toString()}`);
      const json = (await res.json()) as {
        data?: MaintenanceRecordDto[];
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Could not load maintenance records.");
        return;
      }
      setItems(json.data);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, [fixedVehicleId, filterVehicleId]);

  React.useEffect(() => {
    if (fixedVehicleId) return;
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
  }, [fixedVehicleId]);

  React.useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  function openCreate() {
    setEditing(null);
    const defaultVehicle = fixedVehicleId ?? vehicles[0]?.id ?? "";
    setFormVehicleId(defaultVehicle);
    setFormType("");
    setFormServiceDate(todayIstIso());
    setFormOdometerKm("");
    setFormCost("");
    setFormExpenseCategory("MAINTENANCE");
    setFormProvider("");
    setFormNextKm("");
    setFormNextDate("");
    setFormDescription("");
    setFormReceiptId(null);
    setError(null);
    setFormOpen(true);
  }

  function openEdit(rec: MaintenanceRecordDto) {
    setEditing(rec);
    setFormVehicleId(rec.vehicleId);
    setFormType(rec.type);
    setFormServiceDate(rec.serviceDate);
    setFormOdometerKm(String(rec.odometerKm));
    setFormCost(rec.cost ?? "");
    setFormExpenseCategory(rec.expenseCategory ?? "MAINTENANCE");
    setFormProvider(rec.provider ?? "");
    setFormNextKm(rec.nextServiceKm !== null ? String(rec.nextServiceKm) : "");
    setFormNextDate(rec.nextServiceDate ?? "");
    setFormDescription(rec.description ?? "");
    setFormReceiptId(null);
    setError(null);
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const payload = {
        vehicleId: formVehicleId,
        type: formType.trim(),
        serviceDate: formServiceDate,
        odometerKm: Number(formOdometerKm),
        cost: formCost.trim() || (editing ? null : undefined),
        expenseCategory: formExpenseCategory,
        provider: formProvider.trim() || (editing ? null : undefined),
        nextServiceKm: formNextKm.trim() ? Number(formNextKm.trim()) : null,
        nextServiceDate: formNextDate.trim() || null,
        description: formDescription.trim() || (editing ? null : undefined),
        ...(!editing && formReceiptId ? { receiptAttachmentId: formReceiptId } : {}),
      };

      const res = editing
        ? await fetch(`/api/v1/maintenance/${editing.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch("/api/v1/maintenance", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });

      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not save maintenance record.");
        return;
      }

      setFormOpen(false);
      await loadRecords();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-panel border border-rule bg-sheet p-4">
        {!fixedVehicleId ? (
          <div className="w-56">
            <Field id="maint-filter-vehicle" label="Vehicle">
              <Select value={filterVehicleId} onValueChange={setFilterVehicleId}>
                <SelectTrigger id="maint-filter-vehicle">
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
            </Field>
          </div>
        ) : (
          <div>
            <h2 className="font-condensed text-19 font-semibold text-ink">Maintenance</h2>
            <p className="text-13 text-slate">Service history and next-service thresholds.</p>
          </div>
        )}

        <Button type="button" onClick={openCreate}>
          Log maintenance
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
              <TableHead>Service date</TableHead>
              {!fixedVehicleId && <TableHead>Vehicle</TableHead>}
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Odometer</TableHead>
              <TableHead>Provider</TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead>Next service</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={fixedVehicleId ? 7 : 8} className="text-center text-slate py-6">
                  Loading maintenance records...
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={fixedVehicleId ? 7 : 8} className="text-center text-slate py-6">
                  No maintenance records logged yet.
                </TableCell>
              </TableRow>
            ) : (
              items.map((rec) => (
                <TableRow key={rec.id}>
                  <TableCell className="tabular-nums whitespace-nowrap">{rec.serviceDate}</TableCell>
                  {!fixedVehicleId && (
                    <TableCell className="font-medium whitespace-nowrap">
                      {rec.vehicle?.registrationNo ?? rec.vehicleId}
                    </TableCell>
                  )}
                  <TableCell className="font-medium">{rec.type}</TableCell>
                  <TableCell className="text-right tabular-nums whitespace-nowrap">
                    {rec.odometerKm.toLocaleString("en-IN")} km
                  </TableCell>
                  <TableCell className="text-slate">{rec.provider ?? "—"}</TableCell>
                  <TableCell className="text-right font-condensed text-16 font-semibold tabular-nums whitespace-nowrap">
                    {rec.cost ? formatInr(rec.cost) : "—"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="flex items-center gap-2 text-13 tabular-nums">
                      <span>
                        {rec.nextServiceKm !== null
                          ? `${rec.nextServiceKm.toLocaleString("en-IN")} km`
                          : ""}
                        {rec.nextServiceKm !== null && rec.nextServiceDate ? " / " : ""}
                        {rec.nextServiceDate ?? ""}
                        {rec.nextServiceKm === null && !rec.nextServiceDate ? "—" : ""}
                      </span>
                      {rec.dueSoon && <StatusTag variant="unverified">Due soon</StatusTag>}
                    </div>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="inline-flex gap-2">
                      {rec.attachments && rec.attachments.length > 0 && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            const attId = rec.attachments![0]!.id;
                            const res = await fetch(`/api/v1/attachments/${attId}/url`);
                            if (!res.ok) return;
                            const json = (await res.json()) as { data?: { url: string } };
                            if (json.data?.url) {
                              window.open(json.data.url, "_blank", "noopener,noreferrer");
                            }
                          }}
                        >
                          Receipt
                        </Button>
                      )}
                      <Button type="button" variant="secondary" size="sm" onClick={() => openEdit(rec)}>
                        Edit
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit maintenance" : "Log maintenance"}</DialogTitle>
            <DialogDescription>
              Adding a cost creates a linked Maintenance or Repairs expense in the same transaction.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
            {!fixedVehicleId && !editing && (
              <Field id="maint-vehicle" label="Vehicle">
                <Select value={formVehicleId} onValueChange={setFormVehicleId}>
                  <SelectTrigger id="maint-vehicle">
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
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field id="maint-type" label="Service type">
                <Input
                  id="maint-type"
                  placeholder="e.g. Oil change"
                  value={formType}
                  onChange={(e) => setFormType(e.target.value)}
                  required
                />
              </Field>
              <Field id="maint-date" label="Service date">
                <Input
                  id="maint-date"
                  type="date"
                  value={formServiceDate}
                  onChange={(e) => setFormServiceDate(e.target.value)}
                  required
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field id="maint-odometer" label="Odometer (km)">
                <Input
                  id="maint-odometer"
                  type="number"
                  value={formOdometerKm}
                  onChange={(e) => setFormOdometerKm(e.target.value)}
                  required
                />
              </Field>
              <Field id="maint-provider" label="Provider (optional)">
                <Input
                  id="maint-provider"
                  placeholder="Workshop name"
                  value={formProvider}
                  onChange={(e) => setFormProvider(e.target.value)}
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field id="maint-cost" label="Cost INR (optional)">
                <Input
                  id="maint-cost"
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 3500.00"
                  value={formCost}
                  onChange={(e) => setFormCost(e.target.value)}
                />
              </Field>
              <Field id="maint-cat" label="Expense category">
                <Select
                  value={formExpenseCategory}
                  onValueChange={(v) => setFormExpenseCategory(v as "MAINTENANCE" | "REPAIRS")}
                >
                  <SelectTrigger id="maint-cat">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MAINTENANCE">Maintenance</SelectItem>
                    <SelectItem value="REPAIRS">Repairs</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field id="maint-next-km" label="Next service km (optional)">
                <Input
                  id="maint-next-km"
                  type="number"
                  value={formNextKm}
                  onChange={(e) => setFormNextKm(e.target.value)}
                />
              </Field>
              <Field id="maint-next-date" label="Next service date (optional)">
                <Input
                  id="maint-next-date"
                  type="date"
                  value={formNextDate}
                  onChange={(e) => setFormNextDate(e.target.value)}
                />
              </Field>
            </div>

            <Field id="maint-desc" label="Description (optional)">
              <Textarea
                id="maint-desc"
                rows={2}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
              />
            </Field>

            {!editing && (
              <PhotoUploadField
                id="maint-receipt"
                label="Receipt attachment (optional)"
                kind="RECEIPT"
                allowPdf
                value={formReceiptId}
                onChange={setFormReceiptId}
                disabled={submitting}
              />
            )}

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
                {submitting ? "Saving" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
