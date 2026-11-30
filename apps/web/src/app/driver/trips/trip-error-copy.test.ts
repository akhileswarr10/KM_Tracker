import { describe, expect, it } from "vitest";
import { mapTripApiError } from "./trip-error-copy";

describe("Driver trip error copy (DESIGN_BRIEF section 9)", () => {
  const codes = [
    "VEHICLE_BUSY",
    "VEHICLE_INACTIVE",
    "DRIVER_HAS_ACTIVE_TRIP",
    "ODOMETER_TOO_LOW",
    "ODOMETER_OUT_OF_RANGE",
    "TRIP_NOT_ACTIVE",
    "IDEMPOTENCY_CONFLICT",
    "VALIDATION_FAILED",
  ] as const;

  it("maps every contract error code to plain diagnostic copy with no banned phrases or exclamation marks", () => {
    for (const code of codes) {
      const msg = mapTripApiError(code, undefined, { minAllowedKm: 25150 });
      expect(msg.length).toBeGreaterThan(10);
      expect(msg).not.toContain("!");
      expect(msg.toLowerCase()).not.toContain("oops");
      expect(msg.toLowerCase()).not.toContain("sorry");
    }

    const staleMsg = mapTripApiError("VALIDATION_FAILED", undefined, {
      reason: "STALE_TRIP_USE_LATE_CLOSE",
    });
    expect(staleMsg).toContain("16 hours");
  });
});
