import { getConfig } from "../config";
import { getDateStringInTimeZone } from "../timezone";

export interface ServiceDueInput {
  currentOdometer: number;
  nextServiceKm?: number | null | undefined;
  nextServiceDate?: Date | null | undefined;
  now?: Date | undefined;
  serviceAlertKm?: number | undefined;
  dateAlertDays?: number | undefined;
  timeZone?: string | undefined;
}

export interface ServiceDueResult {
  dueSoon: boolean;
  dueByKm: boolean;
  dueByDate: boolean;
}

/**
 * MN-2: A service is "due soon" when currentOdometer >= nextServiceKm - SERVICE_ALERT_KM
 * or nextServiceDate is within 7 days (evaluated in APP_TIMEZONE).
 */
export function isServiceDueSoon(input: ServiceDueInput): ServiceDueResult {
  const config = getConfig();
  const serviceAlertKm = input.serviceAlertKm ?? config.SERVICE_ALERT_KM;
  const dateAlertDays = input.dateAlertDays ?? 7;
  const timeZone = input.timeZone ?? config.APP_TIMEZONE;
  const now = input.now ?? new Date();

  const dueByKm =
    input.nextServiceKm !== null &&
    input.nextServiceKm !== undefined &&
    input.currentOdometer >= input.nextServiceKm - serviceAlertKm;

  let dueByDate = false;
  if (input.nextServiceDate !== null && input.nextServiceDate !== undefined) {
    const todayStr = getDateStringInTimeZone(now, timeZone);
    const todayMidnightUtc = Date.parse(`${todayStr}T00:00:00.000Z`);
    const nextMidnightUtc = Date.UTC(
      input.nextServiceDate.getUTCFullYear(),
      input.nextServiceDate.getUTCMonth(),
      input.nextServiceDate.getUTCDate(),
    );
    const diffDays = (nextMidnightUtc - todayMidnightUtc) / 86_400_000;
    dueByDate = diffDays <= dateAlertDays;
  }

  return {
    dueSoon: dueByKm || dueByDate,
    dueByKm,
    dueByDate,
  };
}
