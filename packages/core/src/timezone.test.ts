import { describe, expect, it } from "vitest";
import {
  endOfDayInTimeZoneUtc,
  getDateStringInTimeZone,
  startOfDayInTimeZoneUtc,
} from "./timezone";

describe("APP_TIMEZONE (Asia/Kolkata) midnight boundary", () => {
  it("buckets UTC timestamps around 18:30Z into the correct IST calendar day", () => {
    const oneMsBeforeIstMidnight = new Date("2026-02-10T18:29:59.999Z");
    const exactIstMidnight = new Date("2026-02-10T18:30:00.000Z");

    expect(getDateStringInTimeZone(oneMsBeforeIstMidnight, "Asia/Kolkata")).toBe("2026-02-10");
    expect(getDateStringInTimeZone(exactIstMidnight, "Asia/Kolkata")).toBe("2026-02-11");

    expect(startOfDayInTimeZoneUtc("2026-02-11", "Asia/Kolkata").toISOString()).toBe(
      "2026-02-10T18:30:00.000Z",
    );
    expect(endOfDayInTimeZoneUtc("2026-02-10", "Asia/Kolkata").toISOString()).toBe(
      "2026-02-10T18:29:59.999Z",
    );
  });
});
