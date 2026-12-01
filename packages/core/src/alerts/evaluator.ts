import { getConfig } from "../config";
import { isServiceDueSoon } from "../maintenance/due-soon";
import { getDateStringInTimeZone } from "../timezone";

export interface AlertVehicleInput {
  id: string;
  registrationNo: string;
  name: string;
  currentOdometer: number;
  insuranceExpiry: Date | null;
  pucExpiry: Date | null;
  latestMaintenance: {
    id: string;
    type: string;
    nextServiceKm: number | null;
    nextServiceDate: Date | null;
  } | null;
}

export interface AlertActiveTripInput {
  id: string;
  vehicleId: string;
  registrationNo: string;
  driverId: string;
  driverName: string;
  startedAt: Date;
}

export interface AlertReviewTripInput {
  id: string;
  vehicleId: string;
  registrationNo: string;
  driverName: string;
  distanceKm: number | null;
  reviewStatus: "NONE" | "PENDING" | "RESOLVED";
  reviewReason: string | null;
}

export interface AlertEvaluationInput {
  now: Date;
  vehicles: AlertVehicleInput[];
  activeTrips: AlertActiveTripInput[];
  reviewOrAnomalyTrips: AlertReviewTripInput[];
  configOverrides?: {
    appTimeZone?: string;
    expiryAlertDays?: readonly number[];
    serviceAlertKm?: number;
    staleTripHours?: number;
    anomalyTripKm?: number;
  };
}

export type AlertAudience = "ADMINS" | "DRIVER";

export interface EvaluatedAlert {
  audience: AlertAudience;
  targetUserId?: string;
  type:
    | "DOCUMENT_EXPIRY"
    | "SERVICE_DUE"
    | "STALE_TRIP"
    | "TRIP_REVIEW_PENDING"
    | "ANOMALY_READING";
  dedupeKey: string;
  title: string;
  body: string;
  entityType: "Vehicle" | "Trip";
  entityId: string;
  payload: Record<string, unknown>;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function diffCalendarDays(targetDateStr: string, todayStr: string): number {
  const [ty, tm, td] = targetDateStr.split("-").map(Number);
  const [cy, cm, cd] = todayStr.split("-").map(Number);
  const targetMs = Date.UTC(ty!, tm! - 1, td!);
  const todayMs = Date.UTC(cy!, cm! - 1, cd!);
  return Math.round((targetMs - todayMs) / MS_PER_DAY);
}

function matchExpiryThreshold(
  daysRemaining: number,
  thresholdsAsc: readonly number[],
): number | null {
  for (const t of thresholdsAsc) {
    if (daysRemaining <= t) {
      return t;
    }
  }
  return null;
}

/**
 * Pure alert evaluator (AL-1, AL-2, MN-2).
 * Given current fleet state, returns every alert that should currently exist,
 * each with a stable dedupeKey and structured payload for future push delivery.
 */
export function evaluateAlerts(input: AlertEvaluationInput): EvaluatedAlert[] {
  const cfg = getConfig();
  const timeZone = input.configOverrides?.appTimeZone ?? cfg.APP_TIMEZONE;
  const expiryThresholds = [
    ...(input.configOverrides?.expiryAlertDays ?? cfg.EXPIRY_ALERT_DAYS),
  ].sort((a, b) => a - b);
  const serviceAlertKm =
    input.configOverrides?.serviceAlertKm ?? cfg.SERVICE_ALERT_KM;
  const staleTripHours =
    input.configOverrides?.staleTripHours ?? cfg.STALE_TRIP_HOURS;
  const anomalyTripKm =
    input.configOverrides?.anomalyTripKm ?? cfg.ANOMALY_TRIP_KM;

  const todayStr = getDateStringInTimeZone(input.now, timeZone);
  const staleCutoffMs = input.now.getTime() - staleTripHours * 60 * 60 * 1000;

  const alerts: EvaluatedAlert[] = [];

  for (const vehicle of input.vehicles) {
    // 1. Insurance & PUC expiry (EXPIRY_ALERT_DAYS: 30, 7, 0)
    const docs: Array<{
      kind: "INSURANCE" | "PUC";
      label: string;
      expiry: Date | null;
    }> = [
      { kind: "INSURANCE", label: "Insurance", expiry: vehicle.insuranceExpiry },
      { kind: "PUC", label: "PUC", expiry: vehicle.pucExpiry },
    ];

    for (const doc of docs) {
      if (!doc.expiry) continue;
      const expiryStr = doc.expiry.toISOString().slice(0, 10);
      const daysRemaining = diffCalendarDays(expiryStr, todayStr);
      const matchedThreshold = matchExpiryThreshold(daysRemaining, expiryThresholds);
      if (matchedThreshold === null) continue;

      const statusText =
        daysRemaining < 0
          ? `expired ${Math.abs(daysRemaining)} day(s) ago`
          : daysRemaining === 0
            ? "expires today"
            : `expires in ${daysRemaining} day(s)`;

      alerts.push({
        audience: "ADMINS",
        type: "DOCUMENT_EXPIRY",
        dedupeKey: `DOC_EXPIRY:${doc.kind}:${vehicle.id}:${matchedThreshold}`,
        title: `${vehicle.registrationNo} ${doc.label} ${daysRemaining <= 0 ? "expired" : "expiring soon"}`,
        body: `${vehicle.registrationNo} (${vehicle.name}) ${doc.label} ${statusText} (${expiryStr}).`,
        entityType: "Vehicle",
        entityId: vehicle.id,
        payload: {
          docType: doc.kind,
          registrationNo: vehicle.registrationNo,
          expiryDate: expiryStr,
          daysRemaining,
          thresholdDays: matchedThreshold,
        },
      });
    }

    // 2. Service due (MN-2)
    if (vehicle.latestMaintenance) {
      const m = vehicle.latestMaintenance;
      const due = isServiceDueSoon({
        currentOdometer: vehicle.currentOdometer,
        nextServiceKm: m.nextServiceKm,
        nextServiceDate: m.nextServiceDate,
        now: input.now,
        timeZone,
        serviceAlertKm,
      });

      if (due.dueSoon) {
        alerts.push({
          audience: "ADMINS",
          type: "SERVICE_DUE",
          dedupeKey: `SERVICE_DUE:${vehicle.id}`,
          title: `${vehicle.registrationNo} service due soon`,
          body: `${vehicle.registrationNo} (${vehicle.name}) is due for ${m.type} (odometer ${vehicle.currentOdometer.toLocaleString("en-IN")} km).`,
          entityType: "Vehicle",
          entityId: vehicle.id,
          payload: {
            vehicleId: vehicle.id,
            registrationNo: vehicle.registrationNo,
            maintenanceType: m.type,
            dueByKm: due.dueByKm,
            dueByDate: due.dueByDate,
            nextServiceKm: m.nextServiceKm,
            nextServiceDate: m.nextServiceDate
              ? m.nextServiceDate.toISOString().slice(0, 10)
              : null,
          },
        });
      }
    }
  }

  // 3. Stale active trips (> STALE_TRIP_HOURS) -> Admins + the trip's Driver
  for (const trip of input.activeTrips) {
    if (trip.startedAt.getTime() >= staleCutoffMs) continue;
    const hoursOpen = Math.floor(
      (input.now.getTime() - trip.startedAt.getTime()) / (60 * 60 * 1000),
    );

    alerts.push({
      audience: "ADMINS",
      type: "STALE_TRIP",
      dedupeKey: `STALE_TRIP:ADMIN:${trip.id}`,
      title: `Stale trip: ${trip.registrationNo}`,
      body: `${trip.driverName} has had ${trip.registrationNo} out for ${hoursOpen} hours.`,
      entityType: "Trip",
      entityId: trip.id,
      payload: {
        tripId: trip.id,
        vehicleId: trip.vehicleId,
        registrationNo: trip.registrationNo,
        driverId: trip.driverId,
        hoursOpen,
      },
    });

    alerts.push({
      audience: "DRIVER",
      targetUserId: trip.driverId,
      type: "STALE_TRIP",
      dedupeKey: `STALE_TRIP:DRIVER:${trip.id}`,
      title: `Active trip open for ${hoursOpen} hours`,
      body: `Your trip on ${trip.registrationNo} has been open for ${hoursOpen} hours. End it when you park.`,
      entityType: "Trip",
      entityId: trip.id,
      payload: {
        tripId: trip.id,
        vehicleId: trip.vehicleId,
        registrationNo: trip.registrationNo,
        hoursOpen,
      },
    });
  }

  // 4. Pending trip reviews & anomalous readings
  for (const trip of input.reviewOrAnomalyTrips) {
    if (trip.reviewStatus === "PENDING") {
      alerts.push({
        audience: "ADMINS",
        type: "TRIP_REVIEW_PENDING",
        dedupeKey: `TRIP_REVIEW:${trip.id}`,
        title: `Trip awaiting review: ${trip.registrationNo}`,
        body: `Trip by ${trip.driverName} on ${trip.registrationNo} needs admin verification.`,
        entityType: "Trip",
        entityId: trip.id,
        payload: {
          tripId: trip.id,
          vehicleId: trip.vehicleId,
          registrationNo: trip.registrationNo,
          reviewReason: trip.reviewReason,
        },
      });
    }

    const isAnomaly =
      trip.reviewStatus !== "RESOLVED" &&
      ((trip.distanceKm !== null && trip.distanceKm > anomalyTripKm) ||
        trip.reviewReason === "LARGE_DISTANCE");

    if (isAnomaly) {
      alerts.push({
        audience: "ADMINS",
        type: "ANOMALY_READING",
        dedupeKey: `ANOMALY_TRIP:${trip.id}`,
        title: `Unusual trip distance: ${trip.registrationNo}`,
        body: `Trip by ${trip.driverName} on ${trip.registrationNo} recorded ${trip.distanceKm ?? "an unusual"} km.`,
        entityType: "Trip",
        entityId: trip.id,
        payload: {
          tripId: trip.id,
          vehicleId: trip.vehicleId,
          registrationNo: trip.registrationNo,
          distanceKm: trip.distanceKm,
          anomalyThresholdKm: anomalyTripKm,
        },
      });
    }
  }

  return alerts;
}
