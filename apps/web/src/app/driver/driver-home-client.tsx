"use client";

import * as React from "react";
import Link from "next/link";
import type { DriverDashboardDto } from "@vkm/validators";
import { DriverShell } from "@/components/shells/driver-shell";
import { Button } from "@/components/ui/button";
import { StatusTag } from "@/components/ui/status-tag";
import { formatInr } from "@/lib/format-money";

function formatIstDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatMonthTodaySubline(
  unverifiedKm: number,
  unresolvedCount: number,
): string {
  const parts: string[] = [];
  if (unverifiedKm > 0) {
    parts.push(`${unverifiedKm.toLocaleString("en-IN")} km unverified`);
  }
  if (unresolvedCount > 0) {
    parts.push(`${unresolvedCount} unresolved`);
  }
  return parts.length > 0 ? parts.join(", ") : "All verified";
}

export function DriverHomeClient() {
  const [data, setData] = React.useState<DriverDashboardDto | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/v1/dashboard/driver");
        const json = (await res.json()) as {
          data?: DriverDashboardDto;
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load your logbook.");
          return;
        }
        setData(json.data);
      } catch {
        if (active) {
          setError("Could not reach the server.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const primaryActionLabel = data?.activeTrip ? "End trip" : "Start trip";

  const actionBar = (
    <Button asChild size="lg" className="min-h-[44px] w-full">
      <Link href="/driver/trips">{primaryActionLabel}</Link>
    </Button>
  );

  return (
    <DriverShell
      title="Logbook"
      driverName={data?.driverName ?? "Driver"}
      activeNav="trips"
      actionBar={actionBar}
    >
      <div className="space-y-6">
        {error && (
          <div role="alert" className="rounded-panel border border-brake bg-sheet p-4 text-14 text-brake">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="rounded-panel border border-rule bg-sheet p-5 text-14 text-slate">
            Loading your logbook...
          </div>
        ) : null}

        {data && (
          <>
            {/* Primary above-the-fold action */}
            <section className="rounded-panel border border-rule bg-sheet p-4 space-y-3">
              {data.activeTrip ? (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-13 text-slate">Active trip</p>
                      <h2 className="font-condensed text-23 font-semibold text-ink">
                        {data.activeTrip.registrationNo}
                      </h2>
                      <p className="text-14 text-slate">{data.activeTrip.vehicleName}</p>
                    </div>
                    {data.activeTrip.isStale ? (
                      <StatusTag variant="unverified">Over 16 hours</StatusTag>
                    ) : (
                      <StatusTag variant="verified">On road</StatusTag>
                    )}
                  </div>

                  {data.staleTripPrompt && (
                    <div
                      role="status"
                      className="rounded-panel border border-milestone bg-chalk p-3 text-14 text-ink"
                    >
                      This trip has been open for {data.staleTripPrompt.hoursOpen} hours. End it when you park to keep your logbook accurate.
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 border-t border-rule pt-3 text-14">
                    <div>
                      <p className="text-13 text-slate">Start reading</p>
                      <p className="font-condensed text-19 font-semibold tabular-nums text-ink">
                        {data.activeTrip.startKm.toLocaleString("en-IN")} km
                      </p>
                    </div>
                    <div>
                      <p className="text-13 text-slate">Started</p>
                      <p className="text-14 tabular-nums text-ink">
                        {formatIstDateTime(data.activeTrip.startedAt)}
                      </p>
                    </div>
                  </div>

                  <Button asChild size="lg" className="min-h-[44px] w-full">
                    <Link href="/driver/trips">End trip</Link>
                  </Button>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <h2 className="font-condensed text-23 font-semibold text-ink">
                      Ready to drive
                    </h2>
                    <p className="text-14 text-slate">
                      Pick a vehicle and enter the odometer reading when you head out.
                    </p>
                  </div>
                  <Button asChild size="lg" className="min-h-[44px] w-full">
                    <Link href="/driver/trips">Start trip</Link>
                  </Button>
                </>
              )}
            </section>

            {/* Quiet distance summary */}
            <section className="rounded-panel border border-rule bg-sheet">
              <div className="grid grid-cols-2 divide-x divide-rule">
                <div className="p-4 space-y-1">
                  <p className="text-13 text-slate">Today</p>
                  <p className="font-condensed text-23 font-semibold tabular-nums text-ink">
                    {data.kmToday.verifiedKm.toLocaleString("en-IN")} km
                  </p>
                  <p className="text-13 text-slate">
                    {formatMonthTodaySubline(
                      data.kmToday.unverifiedKm,
                      data.kmToday.unresolvedCount,
                    )}
                  </p>
                </div>
                <div className="p-4 space-y-1">
                  <p className="text-13 text-slate">This month</p>
                  <p className="font-condensed text-23 font-semibold tabular-nums text-ink">
                    {data.kmThisMonth.verifiedKm.toLocaleString("en-IN")} km
                  </p>
                  <p className="text-13 text-slate">
                    {formatMonthTodaySubline(
                      data.kmThisMonth.unverifiedKm,
                      data.kmThisMonth.unresolvedCount,
                    )}
                  </p>
                </div>
              </div>
            </section>

            {/* Recent trips (ruled list, newest first) */}
            <section className="rounded-panel border border-rule bg-sheet">
              <div className="flex items-center justify-between border-b border-rule px-4 py-3">
                <h2 className="font-condensed text-19 font-semibold text-ink">
                  Recent trips
                </h2>
                <Link href="/driver/trips" className="text-13 text-signboard underline">
                  All trips
                </Link>
              </div>
              {data.recentTrips.length === 0 ? (
                <p className="p-4 text-14 text-slate">
                  No trips yet. Start one when you take a vehicle out.
                </p>
              ) : (
                <ul className="divide-y divide-rule">
                  {data.recentTrips.map((trip) => (
                    <li key={trip.id}>
                      <Link
                        href={`/driver/trips/${trip.id}`}
                        className="flex min-h-[44px] items-center justify-between gap-3 px-4 py-3 hover:bg-chalk"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-14 font-medium text-ink">
                            {trip.registrationNo}
                          </p>
                          <p className="text-13 tabular-nums text-slate">
                            {formatIstDateTime(trip.startedAt)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {!trip.isVerified && (
                            <StatusTag variant="unverified">Unverified</StatusTag>
                          )}
                          <span className="font-condensed text-19 font-semibold tabular-nums text-ink">
                            {trip.distanceKm !== null
                              ? `${trip.distanceKm.toLocaleString("en-IN")} km`
                              : "Pending"}
                          </span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Recent fuel fill-ups (ruled list, newest first) */}
            <section className="rounded-panel border border-rule bg-sheet">
              <div className="flex items-center justify-between border-b border-rule px-4 py-3">
                <h2 className="font-condensed text-19 font-semibold text-ink">
                  Recent fuel fill-ups
                </h2>
                <Link href="/driver/fuel" className="text-13 text-signboard underline">
                  Log fuel
                </Link>
              </div>
              {data.recentFuel.length === 0 ? (
                <p className="p-4 text-14 text-slate">
                  No fuel fill-ups recorded yet.
                </p>
              ) : (
                <ul className="divide-y divide-rule">
                  {data.recentFuel.map((fuel) => (
                    <li
                      key={fuel.id}
                      className="flex min-h-[44px] items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-14 font-medium text-ink">
                          {fuel.registrationNo}
                        </p>
                        <p className="text-13 tabular-nums text-slate">
                          {fuel.odometerKm.toLocaleString("en-IN")} km,{" "}
                          {formatIstDateTime(fuel.filledAt)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-condensed text-16 font-semibold tabular-nums text-ink">
                          {fuel.litres} L
                        </p>
                        <p className="text-13 tabular-nums text-slate">
                          {formatInr(fuel.totalAmount)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </DriverShell>
  );
}
