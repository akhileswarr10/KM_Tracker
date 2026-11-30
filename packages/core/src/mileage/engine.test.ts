import { describe, expect, it } from "vitest";
import {
  calculateVehicleMileage,
  computeFullToFullIntervals,
  computeReserveToReserveIntervals,
  type MileageFillInput,
} from "./engine";

function fill(overrides: Partial<MileageFillInput> & { odometerKm: number }): MileageFillInput {
  return {
    litres: 20,
    tankType: "FULL",
    atReserve: false,
    kmOnReserve: null,
    filledAt: new Date("2026-02-01T10:00:00.000Z"),
    ...overrides,
  };
}

describe("mileage engine (FU-3 to FU-7)", () => {
  it("FU-3 / FU-5: full-to-full worked example (25,000 FULL -> 25,450 FULL 30L = 15 km/L)", () => {
    const fills: MileageFillInput[] = [
      fill({ odometerKm: 25000, litres: 35, tankType: "FULL", filledAt: new Date("2026-02-01T08:00:00Z") }),
      fill({ odometerKm: 25450, litres: 30, tankType: "FULL", filledAt: new Date("2026-02-02T08:00:00Z") }),
    ];

    const res = computeFullToFullIntervals(fills);
    expect(res.intervals).toHaveLength(1);
    expect(res.intervals[0]?.distanceKm).toBe(450);
    expect(res.intervals[0]?.litres).toBe(30);
    expect(res.intervals[0]?.mileageKmPerLitre).toBe(15);
    expect(res.intervals[0]?.isApproximate).toBe(false);
    expect(res.runningMedian).toBe(15);
  });

  it("FU-4 / FU-5: reserve-to-reserve worked example (25,000 30L reserve -> 25,450 28L reserve = 15 km/L)", () => {
    const fills: MileageFillInput[] = [
      fill({ odometerKm: 25000, litres: 30, tankType: "PARTIAL", atReserve: true, filledAt: new Date("2026-02-01T08:00:00Z") }),
      fill({ odometerKm: 25450, litres: 28, tankType: "PARTIAL", atReserve: true, filledAt: new Date("2026-02-02T08:00:00Z") }),
    ];

    const res = computeReserveToReserveIntervals(fills);
    expect(res.intervals).toHaveLength(1);
    expect(res.intervals[0]?.distanceKm).toBe(450);
    expect(res.intervals[0]?.litres).toBe(30);
    expect(res.intervals[0]?.mileageKmPerLitre).toBe(15);
    expect(res.intervals[0]?.isApproximate).toBe(true);
    expect(res.runningMedian).toBe(15);
  });

  it("FU-3: includes partial fills between FULL anchors in the later anchor sum", () => {
    const fills: MileageFillInput[] = [
      fill({ odometerKm: 10000, litres: 40, tankType: "FULL", filledAt: new Date("2026-02-01T08:00:00Z") }),
      fill({ odometerKm: 10200, litres: 10, tankType: "PARTIAL", filledAt: new Date("2026-02-02T08:00:00Z") }),
      fill({ odometerKm: 10450, litres: 20, tankType: "FULL", filledAt: new Date("2026-02-03T08:00:00Z") }),
    ];

    const res = computeFullToFullIntervals(fills);
    expect(res.intervals).toHaveLength(1);
    expect(res.intervals[0]?.distanceKm).toBe(450);
    expect(res.intervals[0]?.litres).toBe(30);
    expect(res.intervals[0]?.mileageKmPerLitre).toBe(15);
  });

  it("FU-6: missed fill produces an implausible result that is flagged and excluded from running median", () => {
    const fills: MileageFillInput[] = [
      fill({ odometerKm: 10000, litres: 20, tankType: "FULL", filledAt: new Date("2026-02-01T08:00:00Z") }),
      fill({ odometerKm: 10300, litres: 20, tankType: "FULL", filledAt: new Date("2026-02-02T08:00:00Z") }), // 15 km/L
      fill({ odometerKm: 10600, litres: 20, tankType: "FULL", filledAt: new Date("2026-02-03T08:00:00Z") }), // 15 km/L
      fill({ odometerKm: 11200, litres: 15, tankType: "FULL", filledAt: new Date("2026-02-04T08:00:00Z") }), // 40 km/L (missed fill!)
      fill({ odometerKm: 11500, litres: 20, tankType: "FULL", filledAt: new Date("2026-02-05T08:00:00Z") }), // 15 km/L
    ];

    const res = computeFullToFullIntervals(fills, 0.4);
    expect(res.intervals).toHaveLength(4);
    expect(res.intervals[2]?.mileageKmPerLitre).toBe(40);
    expect(res.intervals[2]?.isImplausible).toBe(true);
    expect(res.runningMedian).toBe(15);
  });

  it("FU-3 / FU-4: two fills at the same odometer do not create a zero-distance interval", () => {
    const fills: MileageFillInput[] = [
      fill({ odometerKm: 10000, litres: 10, tankType: "FULL", atReserve: true, filledAt: new Date("2026-02-01T08:00:00Z") }),
      fill({ odometerKm: 10000, litres: 15, tankType: "FULL", atReserve: true, filledAt: new Date("2026-02-01T09:00:00Z") }),
    ];

    expect(computeFullToFullIntervals(fills).intervals).toHaveLength(0);
    expect(computeReserveToReserveIntervals(fills).intervals).toHaveLength(0);
  });

  it("FU-6: AUTO chooses the method with valid intervals", () => {
    const reserveOnlyFills: MileageFillInput[] = [
      fill({ odometerKm: 20000, litres: 20, tankType: "PARTIAL", atReserve: true, filledAt: new Date("2026-02-01T08:00:00Z") }),
      fill({ odometerKm: 20300, litres: 18, tankType: "PARTIAL", atReserve: true, filledAt: new Date("2026-02-02T08:00:00Z") }),
    ];

    const report = calculateVehicleMileage(reserveOnlyFills, "AUTO");
    expect(report.methodUsed).toBe("RESERVE_TO_RESERVE");
    expect(report.intervals).toHaveLength(1);
    expect(report.runningMedian).toBe(15);
  });

  it("FU-3: unsorted input produces identical intervals after sorting", () => {
    const unsorted: MileageFillInput[] = [
      fill({ odometerKm: 10450, litres: 20, tankType: "FULL", filledAt: new Date("2026-02-03T08:00:00Z") }),
      fill({ odometerKm: 10000, litres: 40, tankType: "FULL", filledAt: new Date("2026-02-01T08:00:00Z") }),
      fill({ odometerKm: 10200, litres: 10, tankType: "PARTIAL", filledAt: new Date("2026-02-02T08:00:00Z") }),
    ];

    const res = computeFullToFullIntervals(unsorted);
    expect(res.intervals).toHaveLength(1);
    expect(res.intervals[0]?.mileageKmPerLitre).toBe(15);
  });

  it("FU-3 / FU-4: a single fill produces no interval and null runningMedian", () => {
    const single = [fill({ odometerKm: 10000, litres: 25, tankType: "FULL", atReserve: true })];
    const report = calculateVehicleMileage(single, "AUTO");
    expect(report.intervals).toHaveLength(0);
    expect(report.runningMedian).toBeNull();
  });

  it("FU-7: reserve anchors with differing kmOnReserve > RESERVE_KM_TOLERANCE are marked approximate; within tolerance are exact", () => {
    const fills: MileageFillInput[] = [
      fill({ odometerKm: 30000, litres: 20, tankType: "PARTIAL", atReserve: true, kmOnReserve: 4, filledAt: new Date("2026-02-01T08:00:00Z") }),
      fill({ odometerKm: 30300, litres: 20, tankType: "PARTIAL", atReserve: true, kmOnReserve: 8, filledAt: new Date("2026-02-02T08:00:00Z") }), // diff 4 <= 5 -> not approximate
      fill({ odometerKm: 30600, litres: 20, tankType: "PARTIAL", atReserve: true, kmOnReserve: 20, filledAt: new Date("2026-02-03T08:00:00Z") }), // diff 12 > 5 -> approximate
    ];

    const res = computeReserveToReserveIntervals(fills, { reserveKmTolerance: 5 });
    expect(res.intervals).toHaveLength(2);
    expect(res.intervals[0]?.isApproximate).toBe(false);
    expect(res.intervals[1]?.isApproximate).toBe(true);
  });
});
