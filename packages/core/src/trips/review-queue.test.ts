import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import {
  bulkConfirmReviews,
  endTrip,
  endTripUnknown,
  getReviewQueue,
  resolveTripReview,
  startTrip,
  summarizeTripBuckets,
} from "./service";

function makeCtx(user: {
  id: string;
  role: "ADMIN" | "DRIVER";
  name: string;
  loginId: string;
}): ServiceContext {
  return {
    user: {
      id: user.id,
      role: user.role,
      name: user.name,
      loginId: user.loginId,
      isActive: true,
      mustChangePassword: false,
    },
    sessionId: `sess-${user.id}`,
    requestId: `req-${user.id}`,
  };
}

describe("review queue and bulk confirm (TR-6, CL-8, CL-10, AU-1)", () => {
  let db: TestDbContext;

  beforeAll(async () => {
    db = await setupTestDb();
  }, 60_000);

  beforeEach(async () => {
    await db.reset();
  }, 15_000);

  afterAll(async () => {
    if (db) {
      await db.teardown();
    }
  }, 30_000);

  it("TR-6 / CL-8 / CL-10 / AU-1: getReviewQueue returns boundSource and nearbyReadings, and resolving moves km to verified", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const otherDriver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, { initialOdometer: 1000, currentOdometer: 1000 });

    const t0 = new Date("2026-01-10T08:00:00.000Z");
    const tFuel = new Date("2026-01-10T10:00:00.000Z");
    const tNextStart = new Date("2026-01-11T08:00:00.000Z");

    const trip = await startTrip(
      db.prisma,
      makeCtx(driver),
      { vehicleId: vehicle.id, startKm: 1000, destination: "Pune depot" },
      { now: t0 },
    );

    const unknownClosed = await endTripUnknown(
      db.prisma,
      makeCtx(driver),
      trip.id,
      { now: new Date("2026-01-10T12:00:00.000Z") },
    );
    expect(unknownClosed.reviewStatus).toBe("PENDING");
    expect(unknownClosed.endKm).toBeNull();

    // Create a FuelRecord between start and next trip to verify nearbyReadings
    const fuelExpense = await db.prisma.expense.create({
      data: {
        vehicleId: vehicle.id,
        category: "FUEL",
        amount: 2500,
        expenseDate: tFuel,
        addedById: driver.id,
        description: "NH48 Pump",
      },
    });
    await db.prisma.fuelRecord.create({
      data: {
        vehicleId: vehicle.id,
        expenseId: fuelExpense.id,
        recordedById: driver.id,
        filledAt: tFuel,
        odometerKm: 1080,
        litres: 25,
        pricePerLitre: 100,
        tankType: "FULL",
        atReserve: false,
      },
    });

    // Next trip sets endKmUpperBound = 1150 on the unknown trip via CL-7
    await startTrip(
      db.prisma,
      makeCtx(otherDriver),
      { vehicleId: vehicle.id, startKm: 1150, destination: "Mumbai" },
      { now: tNextStart },
    );

    const beforeBuckets = summarizeTripBuckets([
      await db.prisma.trip.findUniqueOrThrow({ where: { id: trip.id } }),
    ]);
    expect(beforeBuckets.verifiedKm).toBe(0);
    expect(beforeBuckets.unresolvedCount).toBe(1);
    expect(beforeBuckets.unresolvedUpperBoundKm).toBe(1150);

    const queue = await getReviewQueue(db.prisma, makeCtx(admin));
    expect(queue.items).toHaveLength(1);
    const item = queue.items[0]!;
    expect(item.id).toBe(trip.id);
    expect(item.destination).toBe("Pune depot");
    expect(item.endKmUpperBound).toBe(1150);
    expect(item.boundSource).not.toBeNull();
    expect(item.boundSource?.source).toBe("TRIP_START");
    expect(item.nearbyReadings.some((r) => r.source === "FUEL" && r.km === 1080)).toBe(true);
    expect(item.bulkEligible).toBe(false);

    // Resolve with 1120 km -> moves 120 km from unresolved to verified + writes audit row with note
    const resolved = await resolveTripReview(db.prisma, makeCtx(admin), trip.id, {
      endKm: 1120,
      note: "Confirmed from driver receipt and fuel log",
    });

    expect(resolved.reviewStatus).toBe("RESOLVED");
    expect(resolved.isVerified).toBe(true);
    expect(resolved.endKm).toBe(1120);

    const afterBuckets = summarizeTripBuckets([resolved]);
    expect(afterBuckets.verifiedKm).toBe(120);
    expect(afterBuckets.unverifiedKm).toBe(0);
    expect(afterBuckets.unresolvedCount).toBe(0);

    const audits = await db.prisma.auditLog.findMany({
      where: { entityType: "Trip", entityId: trip.id, action: "TRIP_REVIEW_RESOLVED" },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]?.reason).toBe("Confirmed from driver receipt and fuel log");
  }, 30_000);

  it("CL-8: acknowledgeUnresolved marks trip RESOLVED while keeping endKm null and isVerified false", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, { initialOdometer: 500, currentOdometer: 500 });

    const trip = await startTrip(
      db.prisma,
      makeCtx(driver),
      { vehicleId: vehicle.id, startKm: 500 },
      { now: new Date("2026-01-12T08:00:00.000Z") },
    );
    await endTripUnknown(
      db.prisma,
      makeCtx(driver),
      trip.id,
      { now: new Date("2026-01-12T10:00:00.000Z") },
    );

    const acknowledged = await resolveTripReview(db.prisma, makeCtx(admin), trip.id, {
      acknowledgeUnresolved: true,
      note: "Paper log missing, accepted as unresolved",
    });

    expect(acknowledged.reviewStatus).toBe("RESOLVED");
    expect(acknowledged.endKm).toBeNull();
    expect(acknowledged.isVerified).toBe(false);
    expect(acknowledged.reviewNote).toBe("Paper log missing, accepted as unresolved");
  }, 30_000);

  it("TR-6 / CL-8 / CL-10: bulkConfirmReviews only confirms trips where endKm === endKmUpperBound and distance < ANOMALY_TRIP_KM", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driverA = await createUser(db.prisma, { role: "DRIVER" });
    const driverB = await createUser(db.prisma, { role: "DRIVER" });
    const driverC = await createUser(db.prisma, { role: "DRIVER" });

    const vehicleA = await createVehicle(db.prisma, { initialOdometer: 1000, currentOdometer: 1000 });
    const vehicleB = await createVehicle(db.prisma, { initialOdometer: 2000, currentOdometer: 2000 });
    const vehicleC = await createVehicle(db.prisma, { initialOdometer: 3000, currentOdometer: 3000 });

    // Eligible trip: handover-closed at 1120, next trip starts at 1120 -> distance 120 < 500, endKm === bound
    const tripEligible = await startTrip(
      db.prisma,
      makeCtx(driverA),
      { vehicleId: vehicleA.id, startKm: 1000 },
      { now: new Date("2026-01-15T08:00:00.000Z") },
    );
    await startTrip(
      db.prisma,
      makeCtx(driverB),
      { vehicleId: vehicleA.id, startKm: 1120, confirmCloseOpenTripId: tripEligible.id },
      { now: new Date("2026-01-15T11:00:00.000Z") },
    );

    // Ineligible 1: late close 2600 (distance 600 >= ANOMALY_TRIP_KM 500), even if bound matches
    const tripOverAnomaly = await startTrip(
      db.prisma,
      makeCtx(driverC),
      { vehicleId: vehicleB.id, startKm: 2000 },
      { now: new Date("2026-01-15T08:00:00.000Z") },
    );
    await endTrip(
      db.prisma,
      makeCtx(driverC),
      tripOverAnomaly.id,
      { endKm: 2600 },
      { now: new Date("2026-01-16T20:00:00.000Z") },
    );
    await db.prisma.trip.update({
      where: { id: tripOverAnomaly.id },
      data: { endKmUpperBound: 2600 },
    });

    // Ineligible 2: endKm (3100) != endKmUpperBound (3150)
    const tripMismatchBound = await startTrip(
      db.prisma,
      makeCtx(driverC),
      { vehicleId: vehicleC.id, startKm: 3000 },
      { now: new Date("2026-01-15T08:00:00.000Z") },
    );
    await endTrip(
      db.prisma,
      makeCtx(driverC),
      tripMismatchBound.id,
      { endKm: 3100 },
      { now: new Date("2026-01-16T20:00:00.000Z") },
    );
    await db.prisma.trip.update({
      where: { id: tripMismatchBound.id },
      data: { endKmUpperBound: 3150 },
    });

    const queue = await getReviewQueue(db.prisma, makeCtx(admin));
    expect(queue.bulkSummary.count).toBe(1);
    expect(queue.bulkSummary.totalKm).toBe(120);
    expect(queue.bulkSummary.tripIds).toEqual([tripEligible.id]);

    const bulkResult = await bulkConfirmReviews(db.prisma, makeCtx(admin), {
      note: "Bulk verified matching next-trip readings",
    });
    expect(bulkResult.confirmedCount).toBe(1);
    expect(bulkResult.totalKm).toBe(120);
    expect(bulkResult.tripIds).toEqual([tripEligible.id]);

    const updatedEligible = await db.prisma.trip.findUniqueOrThrow({
      where: { id: tripEligible.id },
    });
    expect(updatedEligible.reviewStatus).toBe("RESOLVED");
    expect(updatedEligible.isVerified).toBe(true);

    const buckets = summarizeTripBuckets([updatedEligible]);
    expect(buckets.verifiedKm).toBe(120);
    expect(buckets.unverifiedKm).toBe(0);
  }, 30_000);
});
