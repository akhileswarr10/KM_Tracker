import type { PrismaClient } from "@vkm/db";
import { getConfig } from "../config";
import {
  evaluateAlerts,
  type AlertActiveTripInput,
  type AlertReviewTripInput,
  type AlertVehicleInput,
} from "./evaluator";

const MANAGED_DEDUPE_PREFIXES = [
  "DOC_EXPIRY:",
  "SERVICE_DUE:",
  "STALE_TRIP:",
  "TRIP_REVIEW:",
  "ANOMALY_TRIP:",
] as const;

export interface AlertsJobResult {
  evaluatedCount: number;
  createdCount: number;
  resolvedCount: number;
}

/**
 * AL-2: Evaluate current fleet alerts, persist new Notification rows (idempotent by (userId, dedupeKey)),
 * and remove managed notifications whose underlying condition has cleared.
 */
export async function runAlertsJob(
  prisma: PrismaClient,
  now: Date = new Date(),
): Promise<AlertsJobResult> {
  const config = getConfig();

  const [admins, vehicles, latestMaintRows, activeTrips, reviewOrAnomalyTrips] =
    await Promise.all([
      prisma.user.findMany({
        where: { role: "ADMIN", isActive: true },
        select: { id: true },
      }),
      prisma.vehicle.findMany({
        where: { status: "ACTIVE" },
        select: {
          id: true,
          registrationNo: true,
          name: true,
          currentOdometer: true,
          insuranceExpiry: true,
          pucExpiry: true,
        },
      }),
      prisma.$queryRaw<
        Array<{
          vehicleId: string;
          id: string;
          type: string;
          nextServiceKm: number | null;
          nextServiceDate: Date | null;
        }>
      >`
        SELECT DISTINCT ON ("vehicleId")
          "vehicleId",
          "id",
          "type",
          "nextServiceKm",
          "nextServiceDate"
        FROM "MaintenanceRecord"
        WHERE "voidedAt" IS NULL
        ORDER BY "vehicleId", "serviceDate" DESC, "createdAt" DESC
      `,
      prisma.trip.findMany({
        where: { status: "ACTIVE", voidedAt: null },
        select: {
          id: true,
          vehicleId: true,
          driverId: true,
          startedAt: true,
          vehicle: { select: { registrationNo: true } },
          driver: { select: { name: true } },
        },
      }),
      prisma.trip.findMany({
        where: {
          voidedAt: null,
          OR: [
            { reviewStatus: "PENDING" },
            {
              reviewStatus: { not: "RESOLVED" },
              distanceKm: { gt: config.ANOMALY_TRIP_KM },
            },
          ],
        },
        select: {
          id: true,
          vehicleId: true,
          distanceKm: true,
          reviewStatus: true,
          reviewReason: true,
          vehicle: { select: { registrationNo: true } },
          driver: { select: { name: true } },
        },
      }),
    ]);

  const maintByVehicle = new Map<
    string,
    AlertVehicleInput["latestMaintenance"]
  >();
  for (const m of latestMaintRows) {
    maintByVehicle.set(m.vehicleId, {
      id: m.id,
      type: m.type,
      nextServiceKm: m.nextServiceKm,
      nextServiceDate: m.nextServiceDate,
    });
  }

  const vehicleInputs: AlertVehicleInput[] = vehicles.map((v) => ({
    id: v.id,
    registrationNo: v.registrationNo,
    name: v.name,
    currentOdometer: v.currentOdometer,
    insuranceExpiry: v.insuranceExpiry,
    pucExpiry: v.pucExpiry,
    latestMaintenance: maintByVehicle.get(v.id) ?? null,
  }));

  const activeTripInputs: AlertActiveTripInput[] = activeTrips.map((t) => ({
    id: t.id,
    vehicleId: t.vehicleId,
    registrationNo: t.vehicle.registrationNo,
    driverId: t.driverId,
    driverName: t.driver.name,
    startedAt: t.startedAt,
  }));

  const reviewTripInputs: AlertReviewTripInput[] = reviewOrAnomalyTrips.map(
    (t) => ({
      id: t.id,
      vehicleId: t.vehicleId,
      registrationNo: t.vehicle.registrationNo,
      driverName: t.driver.name,
      distanceKm: t.distanceKm,
      reviewStatus: t.reviewStatus,
      reviewReason: t.reviewReason,
    }),
  );

  const evaluated = evaluateAlerts({
    now,
    vehicles: vehicleInputs,
    activeTrips: activeTripInputs,
    reviewOrAnomalyTrips: reviewTripInputs,
  });

  const rowsToEnsure: Array<{
    userId: string;
    type: string;
    dedupeKey: string;
    title: string;
    body: string;
    entityType: string;
    entityId: string;
  }> = [];

  for (const alert of evaluated) {
    if (alert.audience === "ADMINS") {
      for (const admin of admins) {
        rowsToEnsure.push({
          userId: admin.id,
          type: alert.type,
          dedupeKey: alert.dedupeKey,
          title: alert.title,
          body: alert.body,
          entityType: alert.entityType,
          entityId: alert.entityId,
        });
      }
    } else if (alert.targetUserId) {
      rowsToEnsure.push({
        userId: alert.targetUserId,
        type: alert.type,
        dedupeKey: alert.dedupeKey,
        title: alert.title,
        body: alert.body,
        entityType: alert.entityType,
        entityId: alert.entityId,
      });
    }
  }

  const desiredKeys = new Set(
    rowsToEnsure.map((r) => `${r.userId}::${r.dedupeKey}`),
  );

  const existingManaged = await prisma.notification.findMany({
    where: {
      OR: MANAGED_DEDUPE_PREFIXES.map((prefix) => ({
        dedupeKey: { startsWith: prefix },
      })),
    },
    select: { id: true, userId: true, dedupeKey: true },
  });

  const idsToDelete = existingManaged
    .filter((n) => !desiredKeys.has(`${n.userId}::${n.dedupeKey}`))
    .map((n) => n.id);

  let resolvedCount = 0;
  if (idsToDelete.length > 0) {
    const del = await prisma.notification.deleteMany({
      where: { id: { in: idsToDelete } },
    });
    resolvedCount = del.count;
  }

  let createdCount = 0;
  if (rowsToEnsure.length > 0) {
    const created = await prisma.notification.createMany({
      data: rowsToEnsure,
      skipDuplicates: true,
    });
    createdCount = created.count;
  }

  return {
    evaluatedCount: evaluated.length,
    createdCount,
    resolvedCount,
  };
}
