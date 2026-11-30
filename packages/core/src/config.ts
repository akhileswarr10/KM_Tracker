import { z } from "zod";

/**
 * Business rule constants from docs/BUSINESS_RULES.md.
 * Each constant is overridable by an environment variable of the same name.
 */
export const CONSTANTS_DEFAULTS = {
  STALE_TRIP_HOURS: 16, // CL-2
  ANOMALY_TRIP_KM: 500, // TR-6, AL-1
  MILEAGE_PLAUSIBILITY: 0.4, // FU-6
  EXPIRY_ALERT_DAYS: [30, 7, 0] as readonly number[], // AL-1
  SERVICE_ALERT_KM: 500, // MN-2
  RESERVE_KM_TOLERANCE: 5, // FU-7
  DRIVER_EDIT_WINDOW_HOURS: 24, // FU-9
  APP_TIMEZONE: "Asia/Kolkata", // UTC storage, APP_TIMEZONE display
} as const;

export interface AppConfig {
  STALE_TRIP_HOURS: number;
  ANOMALY_TRIP_KM: number;
  MILEAGE_PLAUSIBILITY: number;
  EXPIRY_ALERT_DAYS: readonly number[];
  SERVICE_ALERT_KM: number;
  RESERVE_KM_TOLERANCE: number;
  DRIVER_EDIT_WINDOW_HOURS: number;
  APP_TIMEZONE: string;
}

function parsePositiveNumber(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`Invalid config override for ${name}: expected positive number, got "${raw}"`);
  }
  return num;
}

function parseNonNegativeNumber(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(
      `Invalid config override for ${name}: expected non-negative number, got "${raw}"`,
    );
  }
  return num;
}

function parseNumberList(
  name: string,
  raw: string | undefined,
  fallback: readonly number[],
): readonly number[] {
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const parts = raw.split(",").map((part) => part.trim());
  const parsed = parts.map((part) => {
    const num = Number(part);
    if (part === "" || !Number.isInteger(num) || num < 0) {
      throw new Error(
        `Invalid config override for ${name}: expected comma-separated non-negative integers, got "${raw}"`,
      );
    }
    return num;
  });
  return parsed;
}

function parseTimeZone(raw: string | undefined, fallback: string): string {
  const value = raw === undefined || raw.trim() === "" ? fallback : raw.trim();
  const tzSchema = z.string().refine(
    (tz) => {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    },
    { message: `Invalid config override for APP_TIMEZONE: "${value}"` },
  );
  const result = tzSchema.safeParse(value);
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message ?? "Invalid APP_TIMEZONE");
  }
  return result.data;
}

/**
 * Resolves business rule constants, applying any matching env var overrides.
 */
export function getConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  return {
    STALE_TRIP_HOURS: parsePositiveNumber(
      "STALE_TRIP_HOURS",
      env["STALE_TRIP_HOURS"],
      CONSTANTS_DEFAULTS.STALE_TRIP_HOURS,
    ),
    ANOMALY_TRIP_KM: parsePositiveNumber(
      "ANOMALY_TRIP_KM",
      env["ANOMALY_TRIP_KM"],
      CONSTANTS_DEFAULTS.ANOMALY_TRIP_KM,
    ),
    MILEAGE_PLAUSIBILITY: parsePositiveNumber(
      "MILEAGE_PLAUSIBILITY",
      env["MILEAGE_PLAUSIBILITY"],
      CONSTANTS_DEFAULTS.MILEAGE_PLAUSIBILITY,
    ),
    EXPIRY_ALERT_DAYS: parseNumberList(
      "EXPIRY_ALERT_DAYS",
      env["EXPIRY_ALERT_DAYS"],
      CONSTANTS_DEFAULTS.EXPIRY_ALERT_DAYS,
    ),
    SERVICE_ALERT_KM: parseNonNegativeNumber(
      "SERVICE_ALERT_KM",
      env["SERVICE_ALERT_KM"],
      CONSTANTS_DEFAULTS.SERVICE_ALERT_KM,
    ),
    RESERVE_KM_TOLERANCE: parseNonNegativeNumber(
      "RESERVE_KM_TOLERANCE",
      env["RESERVE_KM_TOLERANCE"],
      CONSTANTS_DEFAULTS.RESERVE_KM_TOLERANCE,
    ),
    DRIVER_EDIT_WINDOW_HOURS: parsePositiveNumber(
      "DRIVER_EDIT_WINDOW_HOURS",
      env["DRIVER_EDIT_WINDOW_HOURS"],
      CONSTANTS_DEFAULTS.DRIVER_EDIT_WINDOW_HOURS,
    ),
    APP_TIMEZONE: parseTimeZone(env["APP_TIMEZONE"], CONSTANTS_DEFAULTS.APP_TIMEZONE),
  };
}
