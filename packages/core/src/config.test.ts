import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CONSTANTS_DEFAULTS, getConfig } from "./config";

function parseConstantsFromBusinessRules(): Map<string, string> {
  const docPath = resolve(import.meta.dirname, "../../../docs/BUSINESS_RULES.md");
  const markdown = readFileSync(docPath, "utf8");
  const lines = markdown.split(/\r?\n/);

  const startIdx = lines.findIndex((line) => line.trim() === "## Constants");
  if (startIdx === -1) {
    throw new Error("Could not find ## Constants section in docs/BUSINESS_RULES.md");
  }

  const constants = new Map<string, string>();
  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i]?.trim() ?? "";
    if (line.startsWith("## ")) {
      break;
    }
    if (!line.startsWith("|")) {
      continue;
    }
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    const name = cells[0];
    const defaultVal = cells[1];
    if (!name || !defaultVal || name === "Name" || /^-+$/.test(name)) {
      continue;
    }
    constants.set(name, defaultVal);
  }
  return constants;
}

describe("config constants", () => {
  it("exports every constant in docs/BUSINESS_RULES.md with matching defaults", () => {
    const docConstants = parseConstantsFromBusinessRules();
    const configKeys = Object.keys(CONSTANTS_DEFAULTS);

    expect(configKeys.sort()).toEqual([...docConstants.keys()].sort());

    const cfg = getConfig({});
    for (const [name, rawDefault] of docConstants.entries()) {
      const value = cfg[name as keyof typeof cfg];
      if (Array.isArray(value)) {
        const expectedList = rawDefault.split(",").map((part) => Number(part.trim()));
        expect(value).toEqual(expectedList);
      } else if (typeof value === "number") {
        expect(value).toBe(Number(rawDefault));
      } else {
        expect(value).toBe(rawDefault);
      }
    }
  });

  it("allows every constant to be overridden by an env var of the same name", () => {
    const cfg = getConfig({
      STALE_TRIP_HOURS: "24",
      ANOMALY_TRIP_KM: "750",
      MILEAGE_PLAUSIBILITY: "0.25",
      EXPIRY_ALERT_DAYS: "45,14,3,0",
      SERVICE_ALERT_KM: "1000",
      RESERVE_KM_TOLERANCE: "10",
      DRIVER_EDIT_WINDOW_HOURS: "12",
      APP_TIMEZONE: "UTC",
    });

    expect(cfg.STALE_TRIP_HOURS).toBe(24);
    expect(cfg.ANOMALY_TRIP_KM).toBe(750);
    expect(cfg.MILEAGE_PLAUSIBILITY).toBe(0.25);
    expect(cfg.EXPIRY_ALERT_DAYS).toEqual([45, 14, 3, 0]);
    expect(cfg.SERVICE_ALERT_KM).toBe(1000);
    expect(cfg.RESERVE_KM_TOLERANCE).toBe(10);
    expect(cfg.DRIVER_EDIT_WINDOW_HOURS).toBe(12);
    expect(cfg.APP_TIMEZONE).toBe("UTC");
  });

  it("throws a clear error on invalid env overrides", () => {
    expect(() => getConfig({ STALE_TRIP_HOURS: "-5" })).toThrowError(/STALE_TRIP_HOURS/);
    expect(() => getConfig({ EXPIRY_ALERT_DAYS: "30,abc" })).toThrowError(/EXPIRY_ALERT_DAYS/);
    expect(() => getConfig({ APP_TIMEZONE: "Invalid/Zone" })).toThrowError(/APP_TIMEZONE/);
  });
});
