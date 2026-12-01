"use client";

import * as React from "react";
import Link from "next/link";
import type { HandoverRecordDto } from "@vkm/validators";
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
import { Textarea } from "@/components/ui/textarea";

interface OptionItem {
  id: string;
  label: string;
}

const CONDITIONS = [
  { value: "GOOD", label: "Good" },
  { value: "MINOR_ISSUES", label: "Minor issues" },
  { value: "NEEDS_ATTENTION", label: "Needs attention" },
] as const;

function conditionTagVariant(c: HandoverRecordDto["condition"]) {
  if (c === "GOOD") return "verified" as const;
  if (c === "MINOR_ISSUES") return "unverified" as const;
  return "error" as const;
}

function conditionLabel(c: HandoverRecordDto["condition"]) {
  if (c === "GOOD") return "Good";
  if (c === "MINOR_ISSUES") return "Minor issues";
  return "Needs attention";
}

function formatIst(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

export function AdminHandoversClient({ fixedVehicleId }: { fixedVehicleId?: string }) {
  const [items, setItems] = React.useState<HandoverRecordDto[]>([]);
  const [vehicles, setVehicles] = React.useState<OptionItem[]>([]);
  const [drivers, setDrivers] = React.useState<OptionItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [formOpen, setFormOpen] = React.useState(false);
  const [vehicleId, setVehicleId] = React.useState<string>(fixedVehicleId ?? "");
  const [fromDriverId, setFromDriverId] = React.useState<string>("NONE");
  const [toDriverId, setToDriverId] = React.useState<string>("");
  const [odometerKm, setOdometerKm] = React.useState<string>("");
  const [condition, setCondition] = React.useState<"GOOD" | "MINOR_ISSUES" | "NEEDS_ATTENTION">(
    "GOOD",
  );
  const [notes, setNotes] = React.useState<string>("");
  const [photoId, setPhotoId] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const loadHandovers = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ pageSize: "50" });
      if (fixedVehicleId) qs.set("vehicleId", fixedVehicleId);
      const res = await fetch(`/api/v1/handovers?${qs.toString()}`);
      const json = (await res.json()) as {
        data?: HandoverRecordDto[];
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Could not load handovers.");
        return;
      }
      setItems(json.data);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, [fixedVehicleId]);

  React.useEffect(() => {
    async function loadOptions() {
      try {
        const [vRes, dRes] = await Promise.all([
          fetch("/api/v1/vehicles?pageSize=100"),
          fetch("/api/v1/users?role=DRIVER&pageSize=100"),
        ]);
        if (vRes.ok) {
          const vj = (await vRes.json()) as {
            data?: Array<{ id: string; registrationNo: string }>;
          };
          setVehicles((vj.data ?? []).map((v) => ({ id: v.id, label: v.registrationNo })));
        }
        if (dRes.ok) {
          const dj = (await dRes.json()) as { data?: Array<{ id: string; name: string }> };
          setDrivers((dj.data ?? []).map((d) => ({ id: d.id, label: d.name })));
        }
      } catch {
        // Non-blocking
      }
    }
    void loadOptions();
    void loadHandovers();
  }, [loadHandovers]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/handovers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vehicleId: fixedVehicleId ?? vehicleId,
          fromDriverId: fromDriverId === "NONE" ? null : fromDriverId,
          toDriverId,
          odometerKm: Number(odometerKm),
          condition,
          notes: notes.trim() || undefined,
          ...(photoId ? { conditionPhotoId: photoId } : {}),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not save handover.");
        return;
      }
      setFormOpen(false);
      await loadHandovers();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-condensed text-19 font-semibold text-ink">Handover timeline</h2>
          <p className="text-13 text-slate">
            Automatic next-driver handovers and manual handover checks.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setVehicleId(fixedVehicleId ?? vehicles[0]?.id ?? "");
            setFromDriverId("NONE");
            setToDriverId(drivers[0]?.id ?? "");
            setOdometerKm("");
            setCondition("GOOD");
            setNotes("");
            setPhotoId(null);
            setFormOpen(true);
          }}
        >
          Log handover
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-panel border border-brake bg-sheet p-3 text-14 text-brake">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-14 text-slate py-4">Loading handovers...</p>
      ) : items.length === 0 ? (
        <p className="text-14 text-slate py-4">No handovers recorded yet.</p>
      ) : (
        <ul className="divide-y divide-rule rounded-panel border border-rule bg-sheet px-4">
          {items.map((h) => (
            <li key={h.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {!fixedVehicleId && (
                    <span className="font-medium text-ink">
                      {h.vehicle?.registrationNo ?? h.vehicleId}
                    </span>
                  )}
                  <span className="text-14 text-ink">
                    {h.fromDriver ? `${h.fromDriver.name} → ` : ""}
                    {h.toDriver?.name ?? h.toDriverId}
                  </span>
                  <StatusTag variant={conditionTagVariant(h.condition)}>
                    {conditionLabel(h.condition)}
                  </StatusTag>
                </div>
                <p className="text-12 text-slate tabular-nums">
                  {formatIst(h.handoverAt)} · {h.odometerKm.toLocaleString("en-IN")} km
                  {h.notes ? ` · ${h.notes}` : ""}
                </p>
                <div className="flex flex-wrap gap-3 text-12">
                  {h.closedTripId && (
                    <Link
                      href={`/admin/trips/${h.closedTripId}`}
                      className="text-signboard hover:underline"
                    >
                      Previous trip
                    </Link>
                  )}
                  {h.openedTripId && (
                    <Link
                      href={`/admin/trips/${h.openedTripId}`}
                      className="text-signboard hover:underline"
                    >
                      Next trip
                    </Link>
                  )}
                </div>
              </div>

              {h.attachments && h.attachments.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    const res = await fetch(`/api/v1/attachments/${h.attachments![0]!.id}/url`);
                    if (!res.ok) return;
                    const json = (await res.json()) as { data?: { url: string } };
                    if (json.data?.url) {
                      window.open(json.data.url, "_blank", "noopener,noreferrer");
                    }
                  }}
                >
                  Condition photo
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Log handover</DialogTitle>
            <DialogDescription>
              Record a manual vehicle handover and condition inspection.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
            {!fixedVehicleId && (
              <Field id="ho-vehicle" label="Vehicle">
                <Select value={vehicleId} onValueChange={setVehicleId}>
                  <SelectTrigger id="ho-vehicle">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {vehicles.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Field id="ho-from" label="From driver (optional)">
                <Select value={fromDriverId} onValueChange={setFromDriverId}>
                  <SelectTrigger id="ho-from">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">None</SelectItem>
                    {drivers.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field id="ho-to" label="To driver">
                <Select value={toDriverId} onValueChange={setToDriverId}>
                  <SelectTrigger id="ho-to">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {drivers.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field id="ho-odo" label="Odometer (km)">
                <Input
                  id="ho-odo"
                  type="number"
                  value={odometerKm}
                  onChange={(e) => setOdometerKm(e.target.value)}
                  required
                />
              </Field>
              <Field id="ho-cond" label="Condition">
                <Select
                  value={condition}
                  onValueChange={(v) =>
                    setCondition(v as "GOOD" | "MINOR_ISSUES" | "NEEDS_ATTENTION")
                  }
                >
                  <SelectTrigger id="ho-cond">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONDITIONS.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field id="ho-notes" label="Notes (optional)">
              <Textarea
                id="ho-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>

            <PhotoUploadField
              id="ho-photo"
              label="Condition photo (optional)"
              kind="CONDITION"
              value={photoId}
              onChange={setPhotoId}
              disabled={submitting}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setFormOpen(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting || !toDriverId}>
                {submitting ? "Saving" : "Save handover"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
