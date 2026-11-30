"use client";

import * as React from "react";
import Link from "next/link";
import { StatusTag } from "@/components/ui/status-tag";

interface AdminCounts {
  staleTripsCount: number;
  pendingReviewsCount: number;
}

export function AdminHomeClient() {
  const [counts, setCounts] = React.useState<AdminCounts | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/v1/trips/stale");
        const json = (await res.json()) as {
          data?: { counts: AdminCounts };
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load fleet counts.");
          return;
        }
        setCounts(json.data.counts);
      } catch {
        if (active) {
          setError("Could not reach the server.");
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="rounded-panel border border-brake bg-sheet p-3 text-14 text-brake">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-panel border border-rule bg-sheet p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-14 font-medium text-slate">Stale open trips</span>
            {counts && counts.staleTripsCount > 0 && (
              <StatusTag variant="unverified">Action needed</StatusTag>
            )}
          </div>
          <p className="font-condensed text-32 font-semibold tabular-nums text-ink">
            {counts ? counts.staleTripsCount : "—"}
          </p>
          <p className="text-14 text-slate">
            Active trips open longer than 16 hours.
          </p>
        </div>

        <div className="rounded-panel border border-rule bg-sheet p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-14 font-medium text-slate">Pending reviews</span>
            {counts && counts.pendingReviewsCount > 0 && (
              <StatusTag variant="unverified">Unverified</StatusTag>
            )}
          </div>
          <p className="font-condensed text-32 font-semibold tabular-nums text-ink">
            {counts ? counts.pendingReviewsCount : "—"}
          </p>
          <p className="text-14 text-slate">
            <Link href="/admin/trips" className="underline text-signboard">
              Open review queue
            </Link>
          </p>
        </div>
      </div>

      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-2">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          On the road now
        </h2>
        <p className="text-14 text-slate">
          Full fleet overview and automated notification ledger will populate here in Phase 8.
        </p>
      </div>
    </div>
  );
}
