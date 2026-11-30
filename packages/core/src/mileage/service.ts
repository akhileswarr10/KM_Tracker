import type { PrismaClient } from "@vkm/db";
import { requireAdmin, type ServiceContext } from "../auth";
import { getConfig } from "../config";
import { AppError } from "../errors";
import { calculateVehicleMileage, type VehicleMileageReport } from "./engine";

export interface VehicleMileageServiceResult extends VehicleMileageReport {
  vehicleId: string;
}

/**
 * FU-8: Compute vehicle mileage from non-voided FuelRecord readings only.
 * Unverified or closed trips are never queried or used.
 */
export async function getVehicleMileage(
  prisma: PrismaClient,
  ctx: ServiceContext,
  vehicleId: string,
): Promise<VehicleMileageServiceResult> {
  requireAdmin(ctx);

  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    select: { id: true, mileageMethod: true },
  });
  if (!vehicle) {
    throw new AppError("NOT_FOUND", "Vehicle not found");
  }

  const fuelRecords = await prisma.fuelRecord.findMany({
    where: {
      vehicleId,
      voidedAt: null,
    },
    select: {
      id: true,
      odometerKm: true,
      litres: true,
      tankType: true,
      atReserve: true,
      kmOnReserve: true,
      filledAt: true,
    },
    orderBy: [{ odometerKm: "asc" }, { filledAt: "asc" }],
  });

  const config = getConfig();
  const report = calculateVehicleMileage(
    fuelRecords.map((f) => ({
      id: f.id,
      odometerKm: f.odometerKm,
      litres: f.litres.toString(),
      tankType: f.tankType,
      atReserve: f.atReserve,
      kmOnReserve: f.kmOnReserve,
      filledAt: f.filledAt,
    })),
    vehicle.mileageMethod,
    {
      plausibilityThreshold: config.MILEAGE_PLAUSIBILITY,
      reserveKmTolerance: config.RESERVE_KM_TOLERANCE,
    },
  );

  return {
    vehicleId: vehicle.id,
    ...report,
  };
}
