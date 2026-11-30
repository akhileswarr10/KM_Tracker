"use client";

import * as React from "react";

export interface DistanceRollProps {
  distanceKm: number;
}

/**
 * DESIGN_BRIEF section 6 & 7: single decorative roll animation (+150 km) when a trip closes.
 * Becomes an instant display when prefers-reduced-motion is reduce.
 */
export function DistanceRoll({ distanceKm }: DistanceRollProps) {
  const [displayedKm, setDisplayedKm] = React.useState<number>(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return distanceKm;
    }
    return 0;
  });

  React.useEffect(() => {
    if (
      typeof window === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      distanceKm <= 0
    ) {
      setDisplayedKm(distanceKm);
      return;
    }

    let rafId = 0;
    const durationMs = 450;
    const startTime = performance.now();

    function step(now: number) {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Ease-out cubic for a crisp mechanical roll settle
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayedKm(Math.round(distanceKm * eased));
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    }

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [distanceKm]);

  return (
    <span className="font-condensed text-34 font-bold tabular-nums text-signboard">
      +{displayedKm.toLocaleString("en-IN")} km
    </span>
  );
}
