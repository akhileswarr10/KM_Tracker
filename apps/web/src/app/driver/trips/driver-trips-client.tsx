"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AvailableVehicleDto, TripDto } from "@vkm/validators";
import { PhotoUploadField } from "@/components/attachments/photo-upload-field";
import { DistanceRoll } from "@/components/odometer/distance-roll";
import { OdometerInput } from "@/components/odometer/odometer-input";
import { InstallPrompt } from "@/components/pwa/install-prompt";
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
import { Textarea } from "@/components/ui/textarea";
import { mapTripApiError } from "./trip-error-copy";

type ActiveTripDto = TripDto & { isStale?: boolean };

type ScreenState =
  | { kind: "loading" }
  | { kind: "picker" }
  | { kind: "start-confirm"; vehicle: AvailableVehicleDto }
  | { kind: "active"; trip: ActiveTripDto }
  | { kind: "end-confirm"; trip: ActiveTripDto }
  | { kind: "result"; trip: TripDto };

const COPY = {
  title: "Trips",
  pickerHeading: "Select a vehicle",
  emptyVehicles: "No active vehicles are available right now.",
  startHeading: "Start trip",
  startOdometerLabel: "Enter the reading on the odometer (km)",
  destinationLabel: "Destination (optional)",
  destinationPlaceholder: "e.g. Kochi port",
  startButton: "Start trip",
  startingButton: "Starting trip",
  backButton: "Back",
  activeHeading: "Active trip",
  endTripButton: "End trip",
  endingButton: "Ending trip",
  endHeading: "End trip",
  doneButton: "Done",
} as const;

function formatTimeIst(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function DriverTripsClient() {
  const router = useRouter();
  const [screen, setScreen] = React.useState<ScreenState>({ kind: "loading" });
  const [vehicles, setVehicles] = React.useState<AvailableVehicleDto[]>([]);
  const [recentTrips, setRecentTrips] = React.useState<TripDto[]>([]);
  const [driverName, setDriverName] = React.useState<string>("Driver");
  const [error, setError] = React.useState<string | null>(null);

  // Start / end form state
  const [odometerKm, setOdometerKm] = React.useState<number | null>(null);
  const [odometerPhotoId, setOdometerPhotoId] = React.useState<string | null>(null);
  const [destination, setDestination] = React.useState("");
  const [handoverCondition, setHandoverCondition] = React.useState<
    "GOOD" | "MINOR_ISSUES" | "NEEDS_ATTENTION"
  >("GOOD");
  const [handoverNotes, setHandoverNotes] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  // Single idempotency key per pending submission prevents double-tap duplicates
  const idempotencyKeyRef = React.useRef<string | null>(null);
  const inFlightRef = React.useRef(false);

  const loadState = React.useCallback(async () => {
    setError(null);
    try {
      const [meRes, activeRes, availRes, historyRes] = await Promise.all([
        fetch("/api/v1/me"),
        fetch("/api/v1/trips/active"),
        fetch("/api/v1/vehicles/available"),
        fetch("/api/v1/trips?pageSize=20&sort=startedAt_desc"),
      ]);

      if (meRes.status === 401 || activeRes.status === 401) {
        router.replace("/login");
        return;
      }

      if (meRes.ok) {
        const meJson = (await meRes.json()) as {
          data?: { user: { name: string }; mustChangePassword: boolean };
        };
        if (meJson.data?.mustChangePassword) {
          router.replace("/change-password");
          return;
        }
        if (meJson.data?.user.name) {
          setDriverName(meJson.data.user.name);
        }
      }

      if (availRes.ok) {
        const availJson = (await availRes.json()) as { data: AvailableVehicleDto[] };
        setVehicles(availJson.data);
      }

      if (historyRes.ok) {
        const histJson = (await historyRes.json()) as { data: TripDto[] };
        setRecentTrips(histJson.data);
      }

      if (activeRes.ok) {
        const activeJson = (await activeRes.json()) as { data: TripDto | null };
        if (activeJson.data) {
          setScreen({ kind: "active", trip: activeJson.data });
          return;
        }
      }

      setScreen({ kind: "picker" });
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
      setScreen({ kind: "picker" });
    }
  }, [router]);

  React.useEffect(() => {
    void loadState();
  }, [loadState]);

  function selectVehicle(vehicle: AvailableVehicleDto) {
    setError(null);
    idempotencyKeyRef.current = generateIdempotencyKey();
    const minKm = vehicle.openTrip
      ? Math.max(vehicle.currentOdometer, vehicle.openTrip.startKm)
      : vehicle.currentOdometer;
    setOdometerKm(minKm);
    setDestination("");
    setHandoverCondition("GOOD");
    setHandoverNotes("");
    setScreen({ kind: "start-confirm", vehicle });
  }

  async function handleStartTrip() {
    if (screen.kind !== "start-confirm" || inFlightRef.current) return;
    const minKm = screen.vehicle.openTrip
      ? Math.max(screen.vehicle.currentOdometer, screen.vehicle.openTrip.startKm)
      : screen.vehicle.currentOdometer;

    if (odometerKm === null || odometerKm < minKm) {
      setError(
        mapTripApiError("ODOMETER_TOO_LOW", undefined, {
          minAllowedKm: minKm,
        }),
      );
      return;
    }

    inFlightRef.current = true;
    setIsSubmitting(true);
    setError(null);
    const key = idempotencyKeyRef.current ?? generateIdempotencyKey();
    idempotencyKeyRef.current = key;

    try {
      const response = await fetch("/api/v1/trips", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({
          vehicleId: screen.vehicle.id,
          startKm: odometerKm,
          ...(odometerPhotoId ? { odometerPhotoId } : {}),
          ...(destination.trim() ? { destination: destination.trim() } : {}),
          ...(screen.vehicle.openTrip
            ? {
                confirmCloseOpenTripId: screen.vehicle.openTrip.tripId,
                handoverCondition,
                ...(handoverNotes.trim() ? { handoverNotes: handoverNotes.trim() } : {}),
              }
            : {}),
        }),
      });

      const json = (await response.json()) as {
        data?: TripDto;
        error?: { code?: string; message?: string; details?: { minAllowedKm?: number } };
      };

      if (!response.ok || !json.data) {
        setError(mapTripApiError(json.error?.code, json.error?.message, json.error?.details));
        return;
      }

      idempotencyKeyRef.current = null;
      await loadState();
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  }

  function openEndConfirm(trip: TripDto) {
    setError(null);
    idempotencyKeyRef.current = generateIdempotencyKey();
    setOdometerKm(trip.startKm);
    setOdometerPhotoId(null);
    setScreen({ kind: "end-confirm", trip });
  }

  async function handleEndTripUnknown(trip: ActiveTripDto) {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsSubmitting(true);
    setError(null);
    const key = generateIdempotencyKey();

    try {
      const response = await fetch(`/api/v1/trips/${trip.id}/end-unknown`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({}),
      });

      const json = (await response.json()) as {
        data?: TripDto;
        error?: { code?: string; message?: string };
      };

      if (!response.ok || !json.data) {
        setError(mapTripApiError(json.error?.code, json.error?.message));
        return;
      }

      setScreen({ kind: "result", trip: json.data });
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleEndTrip() {
    if (screen.kind !== "end-confirm" || inFlightRef.current) return;
    if (odometerKm === null || odometerKm < screen.trip.startKm) {
      setError(
        mapTripApiError("ODOMETER_TOO_LOW", undefined, {
          minAllowedKm: screen.trip.startKm,
        }),
      );
      return;
    }

    inFlightRef.current = true;
    setIsSubmitting(true);
    setError(null);
    const key = idempotencyKeyRef.current ?? generateIdempotencyKey();
    idempotencyKeyRef.current = key;

    try {
      const response = await fetch(`/api/v1/trips/${screen.trip.id}/end`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({
          endKm: odometerKm,
          ...(odometerPhotoId ? { odometerPhotoId } : {}),
        }),
      });

      const json = (await response.json()) as {
        data?: TripDto;
        error?: {
          code?: string;
          message?: string;
          details?: { minAllowedKm?: number; reason?: string };
        };
      };

      if (!response.ok || !json.data) {
        setError(mapTripApiError(json.error?.code, json.error?.message, json.error?.details));
        return;
      }

      idempotencyKeyRef.current = null;
      setScreen({
        kind: "result",
        trip: {
          ...json.data,
          vehicle: screen.trip.vehicle,
        },
      });
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  }

  let actionBar: React.ReactNode = null;
  if (screen.kind === "start-confirm") {
    actionBar = (
      <div className="flex gap-3">
        <Button
          type="button"
          variant="secondary"
          size="lg"
          disabled={isSubmitting}
          onClick={() => {
            setError(null);
            setScreen({ kind: "picker" });
          }}
          className="min-w-[88px]"
        >
          {COPY.backButton}
        </Button>
        <Button
          type="button"
          size="lg"
          disabled={isSubmitting}
          onClick={() => void handleStartTrip()}
          className="flex-1"
        >
          {isSubmitting ? COPY.startingButton : COPY.startButton}
        </Button>
      </div>
    );
  } else if (screen.kind === "active" && !screen.trip.isStale) {
    actionBar = (
      <Button
        type="button"
        size="lg"
        onClick={() => openEndConfirm(screen.trip)}
        className="w-full"
      >
        {COPY.endTripButton}
      </Button>
    );
  } else if (screen.kind === "end-confirm") {
    actionBar = (
      <div className="flex gap-3">
        <Button
          type="button"
          variant="secondary"
          size="lg"
          disabled={isSubmitting}
          onClick={() => {
            setError(null);
            setScreen({ kind: "active", trip: screen.trip });
          }}
          className="min-w-[88px]"
        >
          {COPY.backButton}
        </Button>
        <Button
          type="button"
          size="lg"
          disabled={isSubmitting}
          onClick={() => void handleEndTrip()}
          className="flex-1"
        >
          {isSubmitting ? COPY.endingButton : COPY.endTripButton}
        </Button>
      </div>
    );
  } else if (screen.kind === "result") {
    actionBar = (
      <Button
        type="button"
        size="lg"
        onClick={() => void loadState()}
        className="w-full"
      >
        {COPY.doneButton}
      </Button>
    );
  }

  return (
    <DriverShell title={COPY.title} driverName={driverName} activeNav="trips" actionBar={actionBar}>
      <div className="flex flex-col gap-4">
        {error && (
          <div
            role="alert"
            className="rounded-panel border border-brake bg-sheet px-3.5 py-3 text-14 font-medium text-brake"
          >
            {error}
          </div>
        )}

        {screen.kind === "loading" && (
          <div className="rounded-panel border border-rule bg-sheet p-4 text-14 text-slate">
            Loading trip status
          </div>
        )}

        {screen.kind === "picker" && (
          <section className="rounded-panel border border-rule bg-sheet overflow-hidden">
            <div className="border-b border-rule px-4 py-3">
              <h2 className="font-condensed text-19 font-semibold text-ink">
                {COPY.pickerHeading}
              </h2>
            </div>

            {vehicles.length === 0 ? (
              <p className="p-4 text-14 text-slate">{COPY.emptyVehicles}</p>
            ) : (
              <ul className="divide-y divide-rule">
                {vehicles.map((vehicle) => (
                  <li key={vehicle.id}>
                    <button
                      type="button"
                      onClick={() => selectVehicle(vehicle)}
                      className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-chalk/60 focus-visible:outline-2 focus-visible:outline-signboard focus-visible:-outline-offset-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-condensed text-19 font-semibold text-ink">
                          {vehicle.registrationNo}
                        </div>
                        <div className="truncate text-13 text-slate">
                          {vehicle.name}
                        </div>
                      </div>
                      <div className="flex flex-col items-end shrink-0">
                        <span className="font-condensed text-16 font-semibold tabular-nums text-ink">
                          {vehicle.currentOdometer.toLocaleString("en-IN")} km
                        </span>
                        {vehicle.openTrip && (
                          <StatusTag variant="unverified">Open trip</StatusTag>
                        )}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {screen.kind === "start-confirm" && (
          <section className="flex flex-col gap-5 rounded-panel border border-rule bg-sheet p-4">
            <div className="border-b border-rule pb-3">
              <h2 className="font-condensed text-23 font-semibold text-ink">
                {COPY.startHeading}
              </h2>
              <p className="text-14 text-slate">
                {screen.vehicle.registrationNo} ({screen.vehicle.name})
              </p>
            </div>

            {screen.vehicle.openTrip && (
              <div className="rounded-panel border border-rule bg-chalk p-3 space-y-1.5 text-14">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">Previous trip still open</span>
                  <StatusTag variant="unverified">Needs review</StatusTag>
                </div>
                <p className="text-slate">
                  {screen.vehicle.openTrip.driverName} started a trip at{" "}
                  {formatTimeIst(screen.vehicle.openTrip.startedAt)} with reading{" "}
                  {screen.vehicle.openTrip.startKm.toLocaleString("en-IN")} km.
                </p>
                <p className="text-ink">
                  Enter the current odometer reading below. The previous trip will be closed at
                  this reading and sent for admin review.
                </p>
              </div>
            )}

            <OdometerInput
              id="start-odometer"
              label={COPY.startOdometerLabel}
              lastReadingKm={
                screen.vehicle.openTrip
                  ? Math.max(screen.vehicle.currentOdometer, screen.vehicle.openTrip.startKm)
                  : screen.vehicle.currentOdometer
              }
              value={odometerKm}
              onChange={setOdometerKm}
              disabled={isSubmitting}
              autoFocus
            />

            <Field id="trip-destination" label={COPY.destinationLabel}>
              <Input
                type="text"
                placeholder={COPY.destinationPlaceholder}
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                disabled={isSubmitting}
              />
            </Field>

            <PhotoUploadField
              id="start-odometer-photo"
              label="Odometer photo"
              kind="ODOMETER_START"
              required={Boolean(screen.vehicle.requireOdometerPhoto)}
              value={odometerPhotoId}
              onChange={setOdometerPhotoId}
              disabled={isSubmitting}
            />

            {screen.vehicle.openTrip && (
              <div className="flex flex-col gap-4 border-t border-rule pt-4">
                <Field id="handover-condition" label="Vehicle condition (optional)">
                  <Select
                    value={handoverCondition}
                    onValueChange={(v) =>
                      setHandoverCondition(v as "GOOD" | "MINOR_ISSUES" | "NEEDS_ATTENTION")
                    }
                    disabled={isSubmitting}
                  >
                    <SelectTrigger id="handover-condition">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="GOOD">Good</SelectItem>
                      <SelectItem value="MINOR_ISSUES">Minor issues</SelectItem>
                      <SelectItem value="NEEDS_ATTENTION">Needs attention</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>

                <Field id="handover-notes" label="Condition note (optional)">
                  <Textarea
                    placeholder="Note any scratches, warning lights, or fuel level"
                    value={handoverNotes}
                    onChange={(e) => setHandoverNotes(e.target.value)}
                    disabled={isSubmitting}
                    rows={2}
                  />
                </Field>
              </div>
            )}
          </section>
        )}

        {screen.kind === "active" && (
          <div className="flex flex-col gap-4">
            {screen.trip.isStale && (
              <div
                role="region"
                aria-label="Stale trip reminder"
                className="flex flex-col gap-3 rounded-panel border border-milestone bg-sheet p-4"
              >
                <div className="space-y-1">
                  <h2 className="font-condensed text-23 font-semibold text-ink">
                    Trip still open
                  </h2>
                  <p className="text-14 text-slate">
                    This trip has been open for more than 16 hours. Close it before starting another trip.
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    size="lg"
                    disabled={isSubmitting}
                    onClick={() => openEndConfirm(screen.trip)}
                    className="flex-1"
                  >
                    Enter the end reading
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    disabled={isSubmitting}
                    onClick={() => void handleEndTripUnknown(screen.trip)}
                    className="flex-1"
                  >
                    I don&apos;t remember
                  </Button>
                </div>
              </div>
            )}

            <section className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-4">
            <div className="flex items-start justify-between gap-3 border-b border-rule pb-3">
              <div>
                <h2 className="font-condensed text-23 font-semibold text-ink">
                  {screen.trip.vehicle?.registrationNo ?? "Vehicle"}
                </h2>
                <p className="text-14 text-slate">{screen.trip.vehicle?.name ?? ""}</p>
              </div>
              <StatusTag variant="verified">On trip</StatusTag>
            </div>

            <dl className="divide-y divide-rule text-14">
              <div className="flex items-center justify-between py-2.5 first:pt-0">
                <dt className="text-slate">Start reading</dt>
                <dd className="font-condensed text-19 font-semibold tabular-nums text-ink">
                  {screen.trip.startKm.toLocaleString("en-IN")} km
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate">Time out</dt>
                <dd className="font-medium text-ink tabular-nums">
                  {formatTimeIst(screen.trip.startedAt)}
                </dd>
              </div>
              {screen.trip.destination && (
                <div className="flex items-center justify-between py-2.5 last:pb-0">
                  <dt className="text-slate">Destination</dt>
                  <dd className="font-medium text-ink">{screen.trip.destination}</dd>
                </div>
              )}
            </dl>
            <div className="border-t border-rule pt-3">
              <Link
                href={`/driver/issues?vehicleId=${screen.trip.vehicleId}`}
                className="text-14 font-medium text-signboard hover:underline"
              >
                Report a problem with this vehicle
              </Link>
            </div>
          </section>
          </div>
        )}

        {screen.kind === "end-confirm" && (
          <section className="flex flex-col gap-5 rounded-panel border border-rule bg-sheet p-4">
            <div className="border-b border-rule pb-3">
              <h2 className="font-condensed text-23 font-semibold text-ink">
                {COPY.endHeading}
              </h2>
              <p className="text-14 text-slate">
                {screen.trip.vehicle?.registrationNo ?? "Vehicle"} (started at{" "}
                {screen.trip.startKm.toLocaleString("en-IN")} km)
              </p>
            </div>

            <OdometerInput
              id="end-odometer"
              label={COPY.startOdometerLabel}
              lastReadingKm={screen.trip.startKm}
              value={odometerKm}
              onChange={setOdometerKm}
              disabled={isSubmitting}
              autoFocus
            />

            <PhotoUploadField
              id="end-odometer-photo"
              label="Odometer photo"
              kind="ODOMETER_END"
              value={odometerPhotoId}
              onChange={setOdometerPhotoId}
              disabled={isSubmitting}
            />
          </section>
        )}

        {screen.kind === "result" && (
          <section className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-4">
            <div className="border-b border-rule pb-3 space-y-2">
              {screen.trip.endKm !== null ? (
                <>
                  <DistanceRoll distanceKm={screen.trip.distanceKm ?? 0} />
                  <h2 className="font-condensed text-23 font-semibold text-ink">
                    Trip closed. {(screen.trip.distanceKm ?? 0).toLocaleString("en-IN")} km logged.
                  </h2>
                </>
              ) : (
                <h2 className="font-condensed text-23 font-semibold text-ink">
                  Trip closed. Sent for review.
                </h2>
              )}
            </div>

            <dl className="divide-y divide-rule text-14">
              <div className="flex items-center justify-between py-2.5 first:pt-0">
                <dt className="text-slate">Vehicle</dt>
                <dd className="font-medium text-ink">
                  {screen.trip.vehicle?.registrationNo ?? "Vehicle"}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate">Start reading</dt>
                <dd className="font-condensed text-16 font-semibold tabular-nums text-ink">
                  {screen.trip.startKm.toLocaleString("en-IN")} km
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5 last:pb-0">
                <dt className="text-slate">End reading</dt>
                <dd className="font-condensed text-16 font-semibold tabular-nums text-ink">
                  {(screen.trip.endKm ?? screen.trip.startKm).toLocaleString("en-IN")} km
                </dd>
              </div>
            </dl>
          </section>
        )}

        {screen.kind === "result" && <InstallPrompt showAfterTrip />}

        {(screen.kind === "picker" || screen.kind === "active") && recentTrips.length > 0 && (
          <section className="flex flex-col gap-2 rounded-panel border border-rule bg-sheet p-4">
            <h2 className="font-condensed text-19 font-semibold text-ink border-b border-rule pb-2">
              Trip history
            </h2>
            <ul className="divide-y divide-rule">
              {recentTrips.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`/driver/trips/${item.id}`}
                    className="flex items-center justify-between gap-3 py-3 hover:bg-chalk/60 transition-colors"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-ink">
                          {item.vehicle?.registrationNo ?? "Vehicle"}
                        </span>
                        {item.status === "CLOSED" && !item.isVerified && (
                          <StatusTag variant="unverified">Unverified</StatusTag>
                        )}
                        {item.status === "ACTIVE" && (
                          <StatusTag variant="pending">Active</StatusTag>
                        )}
                      </div>
                      <p className="text-12 text-slate tabular-nums">
                        {formatTimeIst(item.startedAt)} · {item.startKm.toLocaleString("en-IN")}{" "}
                        &rarr;{" "}
                        {item.endKm !== null ? item.endKm.toLocaleString("en-IN") : "—"} km
                      </p>
                    </div>
                    <span className="font-condensed text-16 font-semibold tabular-nums text-ink whitespace-nowrap">
                      {item.distanceKm !== null
                        ? `${item.distanceKm.toLocaleString("en-IN")} km`
                        : "—"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </DriverShell>
  );
}
