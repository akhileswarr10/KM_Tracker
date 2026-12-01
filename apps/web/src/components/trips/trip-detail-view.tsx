"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatusTag } from "@/components/ui/status-tag";

interface AuditEntryDto {
  id: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  reason: string | null;
  requestId: string;
  createdAt: string;
  before: unknown;
  after: unknown;
}

interface TripDetailDto {
  id: string;
  startKm: number;
  endKm: number | null;
  distanceKm: number | null;
  startedAt: string;
  endedAt: string | null;
  status: "ACTIVE" | "CLOSED";
  closureType: string | null;
  closureReason: string | null;
  endKmSource: string | null;
  isVerified: boolean;
  endKmUpperBound: number | null;
  reviewStatus: "NONE" | "PENDING" | "RESOLVED";
  reviewReason: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  destination: string | null;
  vehicle: { id: string; registrationNo: string; name: string };
  driver: { id: string; name: string; loginId: string };
  closedBy?: { id: string; name: string; loginId: string } | null;
  reviewedBy?: { id: string; name: string; loginId: string } | null;
  attachments?: Array<{ id: string; kind: string; mime: string }>;
  auditTrail: AuditEntryDto[];
}

function formatIst(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function formatClosureMethod(type: string | null, source: string | null): string {
  switch (type) {
    case "DRIVER_LIVE":
      return "Driver live close";
    case "DRIVER_LATE":
      return "Driver late close";
    case "DRIVER_UNKNOWN":
      return "Driver unknown end";
    case "NEXT_DRIVER":
      return "Closed by next driver";
    case "ADMIN":
      return source === "ADMIN_ESTIMATE" ? "Admin close (estimate)" : "Admin close (confirmed)";
    default:
      return "Active";
  }
}

export function TripDetailView({
  tripId,
  backHref,
}: {
  tripId: string;
  backHref: string;
}) {
  const [trip, setTrip] = React.useState<TripDetailDto | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/v1/trips/${tripId}`);
        const json = (await res.json()) as {
          data?: TripDetailDto;
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load trip.");
          return;
        }
        setTrip(json.data);
      } catch {
        if (active) setError("Unable to reach the server.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [tripId]);

  if (loading) {
    return (
      <div className="rounded-panel border border-rule bg-sheet p-6 text-14 text-slate">
        Loading trip details...
      </div>
    );
  }

  if (error || !trip) {
    return (
      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-3">
        <p className="text-14 font-medium text-brake">{error ?? "Trip not found."}</p>
        <Link href={backHref} className="text-14 font-medium text-signboard hover:underline">
          Back to trips
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <Link href={backHref} className="text-14 font-medium text-signboard hover:underline">
          Back to trips
        </Link>
      </div>

      <section className="rounded-panel border border-rule bg-sheet p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-3">
          <div>
            <h2 className="font-condensed text-23 font-semibold text-ink">
              {trip.vehicle.registrationNo} — {trip.vehicle.name}
            </h2>
            <p className="text-14 text-slate">Driver: {trip.driver.name}</p>
          </div>
          <div className="flex items-center gap-2">
            {trip.status === "ACTIVE" ? (
              <StatusTag variant="pending">Active</StatusTag>
            ) : trip.isVerified ? (
              <StatusTag variant="verified">Verified</StatusTag>
            ) : (
              <StatusTag variant="unverified">Unverified</StatusTag>
            )}
          </div>
        </div>

        <dl className="grid gap-4 sm:grid-cols-3 text-14">
          <div>
            <dt className="text-12 text-slate">Start reading</dt>
            <dd className="font-condensed text-19 font-semibold tabular-nums text-ink">
              {trip.startKm.toLocaleString("en-IN")} km
            </dd>
            <dd className="text-12 text-slate tabular-nums">{formatIst(trip.startedAt)}</dd>
          </div>
          <div>
            <dt className="text-12 text-slate">End reading</dt>
            <dd className="font-condensed text-19 font-semibold tabular-nums text-ink">
              {trip.endKm !== null
                ? `${trip.endKm.toLocaleString("en-IN")} km`
                : trip.endKmUpperBound !== null
                  ? `Unknown (up to ${trip.endKmUpperBound.toLocaleString("en-IN")} km)`
                  : "Unknown"}
            </dd>
            <dd className="text-12 text-slate tabular-nums">{formatIst(trip.endedAt)}</dd>
          </div>
          <div>
            <dt className="text-12 text-slate">Distance</dt>
            <dd className="font-condensed text-19 font-semibold tabular-nums text-ink">
              {trip.distanceKm !== null ? `${trip.distanceKm.toLocaleString("en-IN")} km` : "—"}
            </dd>
            {trip.destination && (
              <dd className="text-12 text-slate">Destination: {trip.destination}</dd>
            )}
          </div>
        </dl>

        <div className="border-t border-rule pt-4 space-y-2">
          <h3 className="font-condensed text-16 font-semibold text-ink">Closure story</h3>
          <dl className="divide-y divide-rule text-14">
            <div className="flex justify-between py-2">
              <dt className="text-slate">Closed by</dt>
              <dd className="text-ink">{trip.closedBy?.name ?? "—"}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-slate">How</dt>
              <dd className="text-ink">{formatClosureMethod(trip.closureType, trip.endKmSource)}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-slate">When</dt>
              <dd className="tabular-nums text-ink">{formatIst(trip.endedAt)}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-slate">Why / Review</dt>
              <dd className="text-right text-ink">
                {trip.closureReason ?? trip.reviewReason ?? "Standard closure"}
                {trip.reviewNote && (
                  <span className="block text-12 text-slate">{trip.reviewNote}</span>
                )}
              </dd>
            </div>
            {trip.reviewedBy && (
              <div className="flex justify-between py-2">
                <dt className="text-slate">Reviewed by</dt>
                <dd className="text-ink">
                  {trip.reviewedBy.name} ({formatIst(trip.reviewedAt)})
                </dd>
              </div>
            )}
          </dl>
        </div>

        {trip.attachments && trip.attachments.length > 0 && (
          <div className="border-t border-rule pt-4 space-y-2">
            <h3 className="font-condensed text-16 font-semibold text-ink">Odometer photos</h3>
            <div className="flex flex-wrap gap-2">
              {trip.attachments.map((att) => (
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
      </section>

      <section className="rounded-panel border border-rule bg-sheet p-5 space-y-3">
        <h3 className="font-condensed text-19 font-semibold text-ink">Audit trail</h3>
        {trip.auditTrail.length === 0 ? (
          <p className="text-14 text-slate">No audit entries recorded for this trip.</p>
        ) : (
          <ul className="divide-y divide-rule">
            {trip.auditTrail.map((entry) => (
              <li key={entry.id} className="py-3 first:pt-0 last:pb-0 space-y-1 text-14">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-ink">{entry.action}</span>
                  <span className="text-12 text-slate tabular-nums">
                    {formatIst(entry.createdAt)}
                  </span>
                </div>
                <div className="text-13 text-slate">
                  Actor: {entry.actorName ?? "System"}
                  {entry.reason ? ` · Reason: ${entry.reason}` : ""}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
