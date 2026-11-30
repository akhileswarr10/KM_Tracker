import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { createUser, createVehicle, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";
import { endTrip, startTrip } from "./index";

function makeCtx(user: {
  id: string;
  loginId: string;
  name: string;
  role: "ADMIN" | "DRIVER";
}): ServiceContext {
  return {
    user: {
      ...user,
      isActive: true,
      mustChangePassword: false,
    },
    sessionId: randomUUID(),
    requestId: randomUUID(),
  };
}

export async function runConcurrencyScenarios(db: TestDbContext): Promise<void> {
  // Scenario 1: 20 parallel startTrip calls for ONE vehicle from 20 different drivers
  const vehicle = await createVehicle(db.prisma, {
    initialOdometer: 1000,
    currentOdometer: 1000,
  });
  const drivers = await db.prisma.user.createManyAndReturn({
    data: Array.from({ length: 20 }, (_, i) => ({
      loginId: `conc-d-${i}-${randomUUID().slice(0, 6)}`,
      name: `Driver ${i}`,
      role: "DRIVER" as const,
      passwordHash: "argon2id-test-hash",
      isActive: true,
      mustChangePassword: false,
    })),
  });

  const s1Results = await Promise.allSettled(
    drivers.map((d, idx) =>
      startTrip(db.prisma, makeCtx(d), {
        vehicleId: vehicle.id,
        startKm: 1000 + idx,
      }),
    ),
  );

  const s1Fulfilled = s1Results.filter((r) => r.status === "fulfilled");
  const s1Rejected = s1Results.filter(
    (r): r is PromiseRejectedResult => r.status === "rejected",
  );
  if (s1Fulfilled.length !== 1) {
    throw new Error(
      `Expected 1 fulfilled in s1, got ${s1Fulfilled.length}. First rejection: ${String(s1Rejected[0]?.reason)}`,
    );
  }
  expect(s1Rejected.length).toBe(19);
  for (const rej of s1Rejected) {
    expect(rej.reason).toBeInstanceOf(AppError);
    expect((rej.reason as AppError).code).toBe("VEHICLE_BUSY");
  }

  const winningTrip1 = s1Fulfilled[0]!.value;
  const activeForVehicle = await db.prisma.trip.count({
    where: { vehicleId: vehicle.id, status: "ACTIVE" },
  });
  expect(activeForVehicle).toBe(1);

  const vAfterS1 = await db.prisma.vehicle.findUnique({ where: { id: vehicle.id } });
  expect(vAfterS1?.currentOdometer).toBe(winningTrip1.startKm);

  const auditS1 = await db.prisma.auditLog.count({
    where: { entityId: winningTrip1.id, action: "TRIP_STARTED" },
  });
  expect(auditS1).toBe(1);

  // Scenario 2: 10 parallel startTrip calls for ONE driver on 10 different vehicles
  const soloDriver = await createUser(db.prisma, {
    loginId: `conc-solo-${randomUUID().slice(0, 6)}`,
    role: "DRIVER",
  });
  const tenVehicles = await db.prisma.vehicle.createManyAndReturn({
    data: Array.from({ length: 10 }, (_, i) => ({
      registrationNo: `KL01C${i}${randomUUID().slice(0, 4).toUpperCase()}`,
      name: `Test Vehicle ${i}`,
      brand: "Tata",
      model: "Ace",
      type: "LCV",
      fuelType: "DIESEL",
      initialOdometer: 2000,
      currentOdometer: 2000,
      status: "ACTIVE" as const,
      mileageMethod: "AUTO" as const,
      requireOdometerPhoto: false,
    })),
  });

  const s2Results = await Promise.allSettled(
    tenVehicles.map((v, idx) =>
      startTrip(db.prisma, makeCtx(soloDriver), {
        vehicleId: v.id,
        startKm: 2000 + idx,
      }),
    ),
  );

  const s2Fulfilled = s2Results.filter((r) => r.status === "fulfilled");
  const s2Rejected = s2Results.filter(
    (r): r is PromiseRejectedResult => r.status === "rejected",
  );
  expect(s2Fulfilled.length).toBe(1);
  expect(s2Rejected.length).toBe(9);
  for (const rej of s2Rejected) {
    expect(rej.reason).toBeInstanceOf(AppError);
    expect((rej.reason as AppError).code).toBe("DRIVER_HAS_ACTIVE_TRIP");
  }

  const winningTrip2 = s2Fulfilled[0]!.value;
  const activeForDriver = await db.prisma.trip.count({
    where: { driverId: soloDriver.id, status: "ACTIVE" },
  });
  expect(activeForDriver).toBe(1);

  const vAfterS2 = await db.prisma.vehicle.findUnique({ where: { id: winningTrip2.vehicleId } });
  expect(vAfterS2?.currentOdometer).toBe(winningTrip2.startKm);

  const auditS2 = await db.prisma.auditLog.count({
    where: { entityId: winningTrip2.id, action: "TRIP_STARTED" },
  });
  expect(auditS2).toBe(1);

  // Scenario 3: 10 parallel endTrip calls on the same trip -> 1 closes, 9 get TRIP_NOT_ACTIVE
  const s3Results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, idx) =>
      endTrip(db.prisma, makeCtx(soloDriver), winningTrip2.id, {
        endKm: winningTrip2.startKm + 50 + idx,
      }),
    ),
  );

  const s3Fulfilled = s3Results.filter((r) => r.status === "fulfilled");
  const s3Rejected = s3Results.filter(
    (r): r is PromiseRejectedResult => r.status === "rejected",
  );
  expect(s3Fulfilled.length).toBe(1);
  expect(s3Rejected.length).toBe(9);
  for (const rej of s3Rejected) {
    expect(rej.reason).toBeInstanceOf(AppError);
    expect((rej.reason as AppError).code).toBe("TRIP_NOT_ACTIVE");
  }

  const closedTrip = s3Fulfilled[0]!.value;
  const vAfterS3 = await db.prisma.vehicle.findUnique({ where: { id: winningTrip2.vehicleId } });
  expect(vAfterS3?.currentOdometer).toBe(closedTrip.endKm);

  const auditS3 = await db.prisma.auditLog.count({
    where: { entityId: winningTrip2.id, action: "TRIP_CLOSED" },
  });
  expect(auditS3).toBe(1);
}
