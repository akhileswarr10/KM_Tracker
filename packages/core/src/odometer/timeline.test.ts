import { describe, expect, it } from "vitest";
import { validateTimelineReading, type TimelineEvent } from "./timeline";

describe("Odometer timeline validation (OD-1 to OD-5)", () => {
  const t1 = new Date("2026-11-01T08:00:00.000Z");
  const t2 = new Date("2026-11-02T08:00:00.000Z");
  const t3 = new Date("2026-11-03T08:00:00.000Z");

  const baseEvents: TimelineEvent[] = [
    { at: t1, km: 1000, source: "TRIP_START", entityId: "e1" },
    { at: t2, km: 1100, source: "TRIP_END", entityId: "e1" },
    { at: t3, km: 1250, source: "FUEL", entityId: "e2" },
  ];

  it("OD-1 rejects negative or fractional readings", () => {
    expect(() =>
      validateTimelineReading({
        readingKm: -1,
        eventAt: t3,
        events: [],
        initialOdometer: 0,
        currentOdometer: 0,
      }),
    ).toThrowError(/non-negative whole number/);

    expect(() =>
      validateTimelineReading({
        readingKm: 100.5,
        eventAt: t3,
        events: [],
        initialOdometer: 0,
        currentOdometer: 0,
      }),
    ).toThrowError(/non-negative whole number/);
  });

  it("OD-2 / OD-5 allows back-dating strictly between neighbouring readings and rejects outside bounds", () => {
    const between = new Date("2026-11-02T12:00:00.000Z");

    const ok = validateTimelineReading({
      readingKm: 1175,
      eventAt: between,
      events: baseEvents,
      initialOdometer: 900,
      currentOdometer: 1250,
    });
    expect(ok.minAllowedKm).toBe(1100);
    expect(ok.maxAllowedKm).toBe(1250);
    expect(ok.nextCurrentOdometer).toBe(1250);

    // Below earlier neighbour -> ODOMETER_TOO_LOW
    expect(() =>
      validateTimelineReading({
        readingKm: 1099,
        eventAt: between,
        events: baseEvents,
        initialOdometer: 900,
        currentOdometer: 1250,
      }),
    ).toThrowError(/lower than the preceding reading/);

    // Above later neighbour -> ODOMETER_OUT_OF_RANGE
    expect(() =>
      validateTimelineReading({
        readingKm: 1251,
        eventAt: between,
        events: baseEvents,
        initialOdometer: 900,
        currentOdometer: 1250,
      }),
    ).toThrowError(/exceeds the following reading/);
  });

  it("OD-2 handles exact timestamp ties monotonically", () => {
    const tieOk = validateTimelineReading({
      readingKm: 1100,
      eventAt: t2,
      events: baseEvents,
      initialOdometer: 900,
      currentOdometer: 1250,
    });
    expect(tieOk.minAllowedKm).toBe(1100);

    expect(() =>
      validateTimelineReading({
        readingKm: 1099,
        eventAt: t2,
        events: baseEvents,
        initialOdometer: 900,
        currentOdometer: 1250,
      }),
    ).toThrowError(/lower than the preceding reading/);
  });

  it("OD-2 / OD-3 enforces >= currentOdometer for 'now' readings and computes nextCurrentOdometer", () => {
    const now = new Date("2026-11-04T08:00:00.000Z");

    expect(() =>
      validateTimelineReading({
        readingKm: 1249,
        eventAt: now,
        events: baseEvents,
        initialOdometer: 900,
        currentOdometer: 1250,
        isNow: true,
      }),
    ).toThrowError(/lower than the vehicle's current odometer/);

    const ok = validateTimelineReading({
      readingKm: 1300,
      eventAt: now,
      events: baseEvents,
      initialOdometer: 900,
      currentOdometer: 1250,
      isNow: true,
    });
    expect(ok.nextCurrentOdometer).toBe(1300);
  });
});
