import { describe, expect, it } from "vitest";
import { isServiceDueSoon } from "./due-soon";

describe("MN-2: isServiceDueSoon threshold edges", () => {
  const now = new Date("2026-02-10T10:00:00.000Z"); // 2026-02-10 IST

  it("MN-2: triggers dueByKm at exactly nextServiceKm - SERVICE_ALERT_KM (500) and not at 501", () => {
    const atEdge = isServiceDueSoon({
      currentOdometer: 19500,
      nextServiceKm: 20000,
      now,
    });
    expect(atEdge.dueSoon).toBe(true);
    expect(atEdge.dueByKm).toBe(true);

    const beforeEdge = isServiceDueSoon({
      currentOdometer: 19499,
      nextServiceKm: 20000,
      now,
    });
    expect(beforeEdge.dueSoon).toBe(false);
    expect(beforeEdge.dueByKm).toBe(false);
  });

  it("MN-2: triggers dueByDate at 7 days and overdue, and not at 8 days", () => {
    const atSevenDays = isServiceDueSoon({
      currentOdometer: 10000,
      nextServiceDate: new Date("2026-02-17T00:00:00.000Z"),
      now,
    });
    expect(atSevenDays.dueSoon).toBe(true);
    expect(atSevenDays.dueByDate).toBe(true);

    const atEightDays = isServiceDueSoon({
      currentOdometer: 10000,
      nextServiceDate: new Date("2026-02-18T00:00:00.000Z"),
      now,
    });
    expect(atEightDays.dueSoon).toBe(false);
    expect(atEightDays.dueByDate).toBe(false);

    const overdue = isServiceDueSoon({
      currentOdometer: 10000,
      nextServiceDate: new Date("2026-02-09T00:00:00.000Z"),
      now,
    });
    expect(overdue.dueSoon).toBe(true);
    expect(overdue.dueByDate).toBe(true);
  });
});
