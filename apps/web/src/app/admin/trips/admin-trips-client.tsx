"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

interface TimelineEvidenceDto {
  at: string;
  km: number;
  source: string;
  entityId: string;
}

interface ReviewQueueItemDto {
  id: string;
  startKm: number;
  endKm: number | null;
  distanceKm: number | null;
  startedAt: string;
  endedAt: string | null;
  endKmUpperBound: number | null;
  isVerified: boolean;
  reviewReason: string | null;
  destination: string | null;
  vehicle: {
    id: string;
    registrationNo: string;
    name: string;
  };
  driver: {
    id: string;
    name: string;
    loginId: string;
  };
  boundSource: TimelineEvidenceDto | null;
  nearbyReadings: TimelineEvidenceDto[];
  attachments?: Array<{ id: string; kind: string; mime: string }>;
  bulkEligible: boolean;
}

interface ReviewQueuePayload {
  items: ReviewQueueItemDto[];
  bulkSummary: {
    count: number;
    totalKm: number;
    tripIds: string[];
  };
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

function formatReason(reason: string | null): string {
  switch (reason) {
    case "LATE_CLOSURE":
      return "Late closure";
    case "UNKNOWN_END":
      return "Unknown end reading";
    case "NEXT_DRIVER_CLOSURE":
      return "Closed by next driver";
    case "LARGE_DISTANCE":
      return "Large distance";
    case "ZERO_DISTANCE":
      return "Zero distance";
    default:
      return reason ?? "Pending review";
  }
}

export function AdminTripsClient() {
  const [queue, setQueue] = React.useState<ReviewQueuePayload>({
    items: [],
    bulkSummary: { count: 0, totalKm: 0, tripIds: [] },
  });
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  // Side panel resolution state
  const [confirmKm, setConfirmKm] = React.useState("");
  const [reviewNote, setReviewNote] = React.useState("");
  const [overrideBound, setOverrideBound] = React.useState(false);
  const [voidReason, setVoidReason] = React.useState("");
  const [bulkDialogOpen, setBulkDialogOpen] = React.useState(false);

  const loadQueue = React.useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/trips/review-queue");
      if (!response.ok) {
        setError("Unable to load the review queue. Refresh to try again.");
        return;
      }
      const json = (await response.json()) as { data: ReviewQueuePayload };
      setQueue(json.data);
      setSelectedId((prev) => {
        if (prev && json.data.items.some((i) => i.id === prev)) return prev;
        return json.data.items[0]?.id ?? null;
      });
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const selectedTrip = queue.items.find((item) => item.id === selectedId) ?? null;

  React.useEffect(() => {
    if (!selectedTrip) return;
    setActionError(null);
    setConfirmKm(
      selectedTrip.endKm !== null
        ? String(selectedTrip.endKm)
        : selectedTrip.endKmUpperBound !== null
          ? String(selectedTrip.endKmUpperBound)
          : String(selectedTrip.startKm),
    );
    setReviewNote("");
    setOverrideBound(false);
    setVoidReason("");
  }, [selectedTrip]);

  async function handleConfirmReading() {
    if (!selectedTrip) return;
    setActionError(null);
    const parsedKm = Number.parseInt(confirmKm, 10);
    if (!Number.isInteger(parsedKm) || parsedKm < selectedTrip.startKm) {
      setActionError(
        `Enter a whole number of at least ${selectedTrip.startKm.toLocaleString("en-IN")} km.`,
      );
      return;
    }
    if (!reviewNote.trim()) {
      setActionError("Enter a review note describing how this reading was confirmed.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/v1/trips/${selectedTrip.id}/resolve-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endKm: parsedKm,
          note: reviewNote.trim(),
          overrideBound,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setActionError(json.error?.message ?? "Could not resolve this trip.");
        return;
      }
      await loadQueue();
    } catch {
      setActionError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleAcknowledgeUnresolved() {
    if (!selectedTrip) return;
    setActionError(null);
    if (!reviewNote.trim()) {
      setActionError("Enter a note explaining why this trip remains unresolved.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/v1/trips/${selectedTrip.id}/resolve-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          acknowledgeUnresolved: true,
          note: reviewNote.trim(),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setActionError(json.error?.message ?? "Could not acknowledge this trip.");
        return;
      }
      await loadQueue();
    } catch {
      setActionError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleVoidTrip() {
    if (!selectedTrip) return;
    setActionError(null);
    if (!voidReason.trim()) {
      setActionError("Enter a reason before voiding this trip.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/v1/trips/${selectedTrip.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setActionError(json.error?.message ?? "Could not void this trip.");
        return;
      }
      await loadQueue();
    } catch {
      setActionError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleBulkConfirm() {
    setActionError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/v1/trips/review-queue/bulk-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tripIds: queue.bulkSummary.tripIds,
          note: "Bulk confirmed within upper bound",
        }),
      });
      if (!res.ok) {
        setActionError("Could not bulk-confirm the eligible trips.");
        return;
      }
      setBulkDialogOpen(false);
      await loadQueue();
    } catch {
      setActionError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-rule bg-sheet p-3">
        <div className="text-14 text-slate">
          {queue.items.length} {queue.items.length === 1 ? "trip" : "trips"} awaiting review
        </div>
        <Button
          type="button"
          disabled={queue.bulkSummary.count === 0 || isLoading}
          onClick={() => setBulkDialogOpen(true)}
        >
          Bulk confirm ({queue.bulkSummary.count})
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-panel border border-brake bg-sheet px-4 py-3 text-14 font-medium text-brake"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_420px] items-start">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Vehicle</TableHead>
              <TableHead>Driver</TableHead>
              <TableHead className="text-right">Start (km)</TableHead>
              <TableHead className="text-right">End / Bound</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Verification</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={6} className="py-6 text-center text-slate">
                  Loading review queue
                </TableCell>
              </TableRow>
            ) : queue.items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-6 text-center text-slate">
                  No trips waiting for review.
                </TableCell>
              </TableRow>
            ) : (
              queue.items.map((item) => {
                const isSelected = item.id === selectedId;
                return (
                  <TableRow
                    key={item.id}
                    data-state={isSelected ? "selected" : undefined}
                    onClick={() => setSelectedId(item.id)}
                    className="cursor-pointer"
                  >
                    <TableCell className="font-condensed text-16 font-semibold text-ink">
                      {item.vehicle.registrationNo}
                    </TableCell>
                    <TableCell className="text-14 text-ink">{item.driver.name}</TableCell>
                    <TableCell className="text-right font-condensed text-16 tabular-nums text-ink">
                      {item.startKm.toLocaleString("en-IN")}
                    </TableCell>
                    <TableCell className="text-right font-condensed text-16 tabular-nums text-ink">
                      {item.endKm !== null
                        ? item.endKm.toLocaleString("en-IN")
                        : item.endKmUpperBound !== null
                          ? `Up to ${item.endKmUpperBound.toLocaleString("en-IN")}`
                          : "Unknown"}
                    </TableCell>
                    <TableCell className="text-13 text-slate">
                      {formatReason(item.reviewReason)}
                    </TableCell>
                    <TableCell>
                      {!item.isVerified && (
                        <StatusTag variant="unverified">Unverified</StatusTag>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

        {/* Side panel for selected trip evidence and resolution */}
        <aside className="rounded-panel border border-rule bg-sheet p-5 flex flex-col gap-4">
          {!selectedTrip ? (
            <p className="text-14 text-slate">
              Select a trip from the queue to inspect its readings and resolve it.
            </p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-rule pb-3">
                <div>
                  <h2 className="font-condensed text-23 font-semibold text-ink">
                    {selectedTrip.vehicle.registrationNo}
                  </h2>
                  <p className="text-14 text-slate">
                    {selectedTrip.driver.name} ({selectedTrip.driver.loginId})
                  </p>
                </div>
                {!selectedTrip.isVerified && (
                  <StatusTag variant="unverified">Unverified</StatusTag>
                )}
              </div>

              <dl className="divide-y divide-rule text-14">
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate">Started</dt>
                  <dd className="tabular-nums text-ink">{formatIst(selectedTrip.startedAt)}</dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate">Start reading</dt>
                  <dd className="font-condensed text-16 font-semibold tabular-nums text-ink">
                    {selectedTrip.startKm.toLocaleString("en-IN")} km
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate">Upper bound</dt>
                  <dd className="text-right tabular-nums text-ink">
                    {selectedTrip.endKmUpperBound !== null ? (
                      <span>
                        {selectedTrip.endKmUpperBound.toLocaleString("en-IN")} km
                        {selectedTrip.boundSource && (
                          <span className="block text-13 text-slate">
                            From {selectedTrip.boundSource.source} ({formatIst(selectedTrip.boundSource.at)})
                          </span>
                        )}
                      </span>
                    ) : (
                      "No later reading yet"
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate">Reason</dt>
                  <dd className="text-ink">{formatReason(selectedTrip.reviewReason)}</dd>
                </div>
                {selectedTrip.destination && (
                  <div className="flex items-center justify-between py-2">
                    <dt className="text-slate">Destination</dt>
                    <dd className="text-ink">{selectedTrip.destination}</dd>
                  </div>
                )}
              </dl>

              <div className="border-t border-rule pt-3 space-y-2">
                <h3 className="text-13 font-semibold text-slate">
                  Readings between start and bound
                </h3>
                {selectedTrip.nearbyReadings.length === 0 ? (
                  <p className="text-13 text-slate">No intermediate readings recorded.</p>
                ) : (
                  <ul className="divide-y divide-rule text-13">
                    {selectedTrip.nearbyReadings.map((ev, idx) => (
                      <li key={`${ev.entityId}-${idx}`} className="flex justify-between py-1.5">
                        <span className="text-slate">
                          {ev.source} ({formatIst(ev.at)})
                        </span>
                        <span className="font-medium tabular-nums text-ink">
                          {ev.km.toLocaleString("en-IN")} km
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {selectedTrip.attachments && selectedTrip.attachments.length > 0 && (
                <div className="space-y-1.5 border-t border-rule pt-3">
                  <h3 className="text-12 font-semibold uppercase tracking-wide text-slate">
                    Odometer photos
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {selectedTrip.attachments.map((att) => (
                      <Button
                        key={att.id}
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          const res = await fetch(`/api/v1/attachments/${att.id}/url`);
                          if (!res.ok) return;
                          const json = (await res.json()) as { data?: { url: string } };
                          if (json.data?.url) {
                            window.open(json.data.url, "_blank", "noopener,noreferrer");
                          }
                        }}
                      >
                        {att.kind === "ODOMETER_START" ? "Start photo" : "End photo"}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {actionError && (
                <div
                  role="alert"
                  className="rounded-input border border-brake bg-sheet px-3 py-2 text-13 font-medium text-brake"
                >
                  {actionError}
                </div>
              )}

              <div className="flex flex-col gap-3 border-t border-rule pt-3">
                <Field id="resolve-end-km" label="Confirmed end reading (km)">
                  <Input
                    type="number"
                    min={selectedTrip.startKm}
                    step={1}
                    value={confirmKm}
                    onChange={(e) => setConfirmKm(e.target.value)}
                    disabled={isSubmitting}
                  />
                </Field>

                <div className="flex items-center gap-2">
                  <Checkbox
                    id="override-bound"
                    checked={overrideBound}
                    onCheckedChange={(c) => setOverrideBound(c === true)}
                    disabled={isSubmitting}
                  />
                  <Label htmlFor="override-bound" className="text-13 text-ink">
                    Override upper bound (requires note below)
                  </Label>
                </div>

                <Field id="resolve-note" label="Review note" required>
                  <Textarea
                    rows={2}
                    placeholder="Record how this reading was verified"
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    disabled={isSubmitting}
                  />
                </Field>

                <Button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleConfirmReading()}
                >
                  Confirm reading
                </Button>

                {selectedTrip.endKm === null && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isSubmitting}
                    onClick={() => void handleAcknowledgeUnresolved()}
                  >
                    Acknowledge unresolved
                  </Button>
                )}
              </div>

              <div className="flex flex-col gap-2 border-t border-rule pt-3">
                <Field id="void-reason" label="Void reason">
                  <Input
                    type="text"
                    placeholder="Reason for voiding this trip"
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                    disabled={isSubmitting}
                  />
                </Field>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isSubmitting}
                  onClick={() => void handleVoidTrip()}
                >
                  Void trip
                </Button>
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Bulk-confirm confirmation dialog */}
      <Dialog open={bulkDialogOpen} onOpenChange={setBulkDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm eligible trips</DialogTitle>
            <DialogDescription>
              This will mark {queue.bulkSummary.count}{" "}
              {queue.bulkSummary.count === 1 ? "trip" : "trips"} totalling{" "}
              {queue.bulkSummary.totalKm.toLocaleString("en-IN")} km as verified. Each trip has an
              end reading equal to its upper bound and is under the anomaly threshold.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={isSubmitting}
              onClick={() => setBulkDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" disabled={isSubmitting} onClick={() => void handleBulkConfirm()}>
              Confirm {queue.bulkSummary.count}{" "}
              {queue.bulkSummary.count === 1 ? "trip" : "trips"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
