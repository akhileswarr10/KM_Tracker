export type MileageMethodConfig = "FULL_TO_FULL" | "RESERVE_TO_RESERVE" | "AUTO";
export type ActiveMileageMethod = "FULL_TO_FULL" | "RESERVE_TO_RESERVE";

export interface MileageFillInput {
  id?: string | undefined;
  odometerKm: number;
  litres: number | string;
  tankType: "FULL" | "PARTIAL";
  atReserve: boolean;
  kmOnReserve?: number | null | undefined;
  filledAt: Date;
}

export interface MileageAnchorSummary {
  id?: string | undefined;
  odometerKm: number;
  filledAt: string;
  kmOnReserve: number | null;
}

export interface MileageInterval {
  method: ActiveMileageMethod;
  startAnchor: MileageAnchorSummary;
  endAnchor: MileageAnchorSummary;
  distanceKm: number;
  litres: number;
  mileageKmPerLitre: number;
  isApproximate: boolean;
  isImplausible: boolean;
}

export interface MethodMileageResult {
  method: ActiveMileageMethod;
  intervals: MileageInterval[];
  runningMedian: number | null;
}

export interface VehicleMileageReport {
  configuredMethod: MileageMethodConfig;
  methodUsed: ActiveMileageMethod;
  runningMedian: number | null;
  intervals: MileageInterval[];
  fullToFull: MethodMileageResult;
  reserveToReserve: MethodMileageResult;
}

export interface MileageCalculationOptions {
  plausibilityThreshold?: number | undefined;
  reserveKmTolerance?: number | undefined;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function toNumber(val: number | string): number {
  return typeof val === "number" ? val : Number(val);
}

/**
 * Compute median of a non-empty numeric array, or null when empty.
 */
export function computeMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return round2(sorted[mid]!);
  }
  return round2((sorted[mid - 1]! + sorted[mid]!) / 2);
}

function sortFills(fills: readonly MileageFillInput[]): MileageFillInput[] {
  return [...fills].sort((a, b) => {
    if (a.odometerKm !== b.odometerKm) {
      return a.odometerKm - b.odometerKm;
    }
    return a.filledAt.getTime() - b.filledAt.getTime();
  });
}

function toAnchorSummary(fill: MileageFillInput): MileageAnchorSummary {
  return {
    ...(fill.id !== undefined ? { id: fill.id } : {}),
    odometerKm: fill.odometerKm,
    filledAt: fill.filledAt.toISOString(),
    kmOnReserve: fill.kmOnReserve ?? null,
  };
}

function applyPlausibilityAndMedian(
  rawIntervals: MileageInterval[],
  plausibilityThreshold: number,
): { intervals: MileageInterval[]; runningMedian: number | null } {
  if (rawIntervals.length === 0) {
    return { intervals: [], runningMedian: null };
  }

  const allMileages = rawIntervals.map((i) => i.mileageKmPerLitre);
  const baselineMedian = computeMedian(allMileages);

  // FU-6: Flag results further than MILEAGE_PLAUSIBILITY (40%) from the running median
  const flagged = rawIntervals.map((interval) => {
    if (
      rawIntervals.length < 3 ||
      baselineMedian === null ||
      baselineMedian <= 0
    ) {
      return interval;
    }
    const deviation = Math.abs(interval.mileageKmPerLitre - baselineMedian) / baselineMedian;
    return {
      ...interval,
      isImplausible: deviation > plausibilityThreshold,
    };
  });

  // FU-6: Exclude flagged intervals from the running median
  const plausibleMileages = flagged
    .filter((i) => !i.isImplausible)
    .map((i) => i.mileageKmPerLitre);

  return {
    intervals: flagged,
    runningMedian: computeMedian(plausibleMileages),
  };
}

/**
 * FU-3: Full-to-full mileage.
 * Anchors are FULL fills. For consecutive anchors a (earlier) and b (later):
 * distance = b.odometerKm - a.odometerKm;
 * litres = sum of litres of fills with odometer > a and <= b (later fill + partials between).
 */
export function computeFullToFullIntervals(
  fills: readonly MileageFillInput[],
  plausibilityThreshold = 0.4,
): MethodMileageResult {
  const sorted = sortFills(fills);
  const anchorIndices: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i]!.tankType === "FULL") {
      anchorIndices.push(i);
    }
  }

  const rawIntervals: MileageInterval[] = [];
  for (let k = 0; k + 1 < anchorIndices.length; k++) {
    const idxA = anchorIndices[k]!;
    const idxB = anchorIndices[k + 1]!;
    const a = sorted[idxA]!;
    const b = sorted[idxB]!;

    const distanceKm = b.odometerKm - a.odometerKm;
    if (distanceKm <= 0) {
      continue;
    }

    let litresSum = 0;
    for (let i = idxA + 1; i <= idxB; i++) {
      const f = sorted[i]!;
      if (f.odometerKm > a.odometerKm && f.odometerKm <= b.odometerKm) {
        litresSum += toNumber(f.litres);
      }
    }

    if (litresSum <= 0) {
      continue;
    }

    rawIntervals.push({
      method: "FULL_TO_FULL",
      startAnchor: toAnchorSummary(a),
      endAnchor: toAnchorSummary(b),
      distanceKm,
      litres: round2(litresSum),
      mileageKmPerLitre: round2(distanceKm / litresSum),
      isApproximate: false,
      isImplausible: false,
    });
  }

  const { intervals, runningMedian } = applyPlausibilityAndMedian(
    rawIntervals,
    plausibilityThreshold,
  );
  return {
    method: "FULL_TO_FULL",
    intervals,
    runningMedian,
  };
}

/**
 * FU-4 / FU-7: Reserve-to-reserve mileage.
 * Anchors are fills with atReserve = true. For consecutive anchors a (earlier) and b (later):
 * distance = b.odometerKm - a.odometerKm;
 * litres = sum of litres of fills with odometer >= a and < b (earlier fill + fills between; never b).
 * FU-7: Approximate unless both anchors have kmOnReserve recorded and |a - b| <= RESERVE_KM_TOLERANCE.
 */
export function computeReserveToReserveIntervals(
  fills: readonly MileageFillInput[],
  options: MileageCalculationOptions = {},
): MethodMileageResult {
  const plausibilityThreshold = options.plausibilityThreshold ?? 0.4;
  const reserveKmTolerance = options.reserveKmTolerance ?? 5;

  const sorted = sortFills(fills);
  const anchorIndices: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i]!.atReserve) {
      anchorIndices.push(i);
    }
  }

  const rawIntervals: MileageInterval[] = [];
  for (let k = 0; k + 1 < anchorIndices.length; k++) {
    const idxA = anchorIndices[k]!;
    const idxB = anchorIndices[k + 1]!;
    const a = sorted[idxA]!;
    const b = sorted[idxB]!;

    const distanceKm = b.odometerKm - a.odometerKm;
    if (distanceKm <= 0) {
      continue;
    }

    let litresSum = 0;
    for (let i = idxA; i < idxB; i++) {
      const f = sorted[i]!;
      if (f.odometerKm >= a.odometerKm && f.odometerKm < b.odometerKm) {
        litresSum += toNumber(f.litres);
      }
    }

    if (litresSum <= 0) {
      continue;
    }

    // FU-7: Approximate unless both anchors have kmOnReserve and differ by <= RESERVE_KM_TOLERANCE
    const hasExactReserveBounds =
      a.kmOnReserve !== null &&
      a.kmOnReserve !== undefined &&
      b.kmOnReserve !== null &&
      b.kmOnReserve !== undefined &&
      Math.abs(a.kmOnReserve - b.kmOnReserve) <= reserveKmTolerance;

    rawIntervals.push({
      method: "RESERVE_TO_RESERVE",
      startAnchor: toAnchorSummary(a),
      endAnchor: toAnchorSummary(b),
      distanceKm,
      litres: round2(litresSum),
      mileageKmPerLitre: round2(distanceKm / litresSum),
      isApproximate: !hasExactReserveBounds,
      isImplausible: false,
    });
  }

  const { intervals, runningMedian } = applyPlausibilityAndMedian(
    rawIntervals,
    plausibilityThreshold,
  );
  return {
    method: "RESERVE_TO_RESERVE",
    intervals,
    runningMedian,
  };
}

/**
 * FU-3 to FU-8: Compute both methods and pick the active method for AUTO.
 */
export function calculateVehicleMileage(
  fills: readonly MileageFillInput[],
  configuredMethod: MileageMethodConfig,
  options: MileageCalculationOptions = {},
): VehicleMileageReport {
  const plausibilityThreshold = options.plausibilityThreshold ?? 0.4;
  const fullToFull = computeFullToFullIntervals(fills, plausibilityThreshold);
  const reserveToReserve = computeReserveToReserveIntervals(fills, options);

  let methodUsed: ActiveMileageMethod;
  if (configuredMethod === "FULL_TO_FULL") {
    methodUsed = "FULL_TO_FULL";
  } else if (configuredMethod === "RESERVE_TO_RESERVE") {
    methodUsed = "RESERVE_TO_RESERVE";
  } else {
    // FU-6: AUTO uses whichever has valid intervals, preferring exact FULL_TO_FULL if both have intervals
    if (fullToFull.intervals.length > 0) {
      methodUsed = "FULL_TO_FULL";
    } else if (reserveToReserve.intervals.length > 0) {
      methodUsed = "RESERVE_TO_RESERVE";
    } else {
      methodUsed = "FULL_TO_FULL";
    }
  }

  const chosen = methodUsed === "FULL_TO_FULL" ? fullToFull : reserveToReserve;

  return {
    configuredMethod,
    methodUsed,
    runningMedian: chosen.runningMedian,
    intervals: chosen.intervals,
    fullToFull,
    reserveToReserve,
  };
}
