import { getConfig } from "./config";

const YYYY_MM_DD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function getLocalParts(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  return {
    year: Number(map["year"]),
    month: Number(map["month"]),
    day: Number(map["day"]),
    hour: Number(map["hour"]),
    minute: Number(map["minute"]),
    second: Number(map["second"]),
  };
}

/**
 * Return the YYYY-MM-DD calendar date in APP_TIMEZONE (default Asia/Kolkata).
 */
export function getDateStringInTimeZone(
  date: Date,
  timeZone: string = getConfig().APP_TIMEZONE,
): string {
  const p = getLocalParts(date, timeZone);
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/**
 * Convert a YYYY-MM-DD local date in `timeZone` to the UTC Date of its 00:00:00.000 start.
 */
export function startOfDayInTimeZoneUtc(
  yyyyMmDd: string,
  timeZone: string = getConfig().APP_TIMEZONE,
): Date {
  const match = YYYY_MM_DD_RE.exec(yyyyMmDd.trim());
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD date: ${yyyyMmDd}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const utcGuess = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const local = getLocalParts(new Date(utcGuess), timeZone);
  const localAsUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
    0,
  );
  const offsetMs = localAsUtc - utcGuess;
  return new Date(utcGuess - offsetMs);
}

/**
 * Convert a YYYY-MM-DD local date in `timeZone` to the UTC Date of its 23:59:59.999 end.
 */
export function endOfDayInTimeZoneUtc(
  yyyyMmDd: string,
  timeZone: string = getConfig().APP_TIMEZONE,
): Date {
  const match = YYYY_MM_DD_RE.exec(yyyyMmDd.trim());
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD date: ${yyyyMmDd}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const nextDayDate = new Date(Date.UTC(year, month - 1, day + 1, 0, 0, 0, 0));
  const nextYyyyMmDd = `${nextDayDate.getUTCFullYear()}-${String(nextDayDate.getUTCMonth() + 1).padStart(2, "0")}-${String(nextDayDate.getUTCDate()).padStart(2, "0")}`;
  const nextStart = startOfDayInTimeZoneUtc(nextYyyyMmDd, timeZone);
  return new Date(nextStart.getTime() - 1);
}

/**
 * Parse a `from` filter (either YYYY-MM-DD in APP_TIMEZONE or ISO-8601 datetime) into UTC Date.
 */
export function parseDateRangeStartUtc(
  value: string,
  timeZone: string = getConfig().APP_TIMEZONE,
): Date {
  if (YYYY_MM_DD_RE.test(value.trim())) {
    return startOfDayInTimeZoneUtc(value, timeZone);
  }
  return new Date(value);
}

/**
 * Parse a `to` filter (either YYYY-MM-DD in APP_TIMEZONE or ISO-8601 datetime) into UTC Date.
 */
export function parseDateRangeEndUtc(
  value: string,
  timeZone: string = getConfig().APP_TIMEZONE,
): Date {
  if (YYYY_MM_DD_RE.test(value.trim())) {
    return endOfDayInTimeZoneUtc(value, timeZone);
  }
  return new Date(value);
}
