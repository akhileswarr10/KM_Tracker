import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { CONSTANTS_DEFAULTS } from "../config";
import {
  adminCloseTrip,
  correctTrip,
  endTrip,
  endTripUnknown,
  resolveTripReview,
  startTrip,
  summarizeTripBuckets,
  voidTrip,
} from "./index";

describe("Trip closure methods, bounds, resolution, and buckets (real Postgres)", () => {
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
  }, 15_000);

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

  it("CL-3 CL-9 CL-7 chains three unknown trips on one vehicle and caps each bound from subsequent readings", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });
    const ctx = makeCtx(driver);

    const t1Start = new Date("2026-11-28T08:00:00.000Z");
    const t2Start = new Date("2026-11-28T12:00:00.000Z");
    const t3Start = new Date("2026-11-28T16:00:00.000Z");
    const t4Start = new Date("2026-11-28T20:00:00.000Z");

    // Trip 1: starts at 1000, closed as UNKNOWN -> frees vehicle immediately (CL-9)
    const trip1 = await startTrip(db.prisma, ctx, { vehicleId: vehicle.id, startKm: 1000 }, { now: t1Start });
    const closed1 = await endTripUnknown(db.prisma, ctx, trip1.id, { now: new Date("2026-11-28T09:00:00.000Z") });
    expect(closed1.endKm).toBeNull();
    expect(closed1.distanceKm).toBeNull();
    expect(closed1.endKmSource).toBe("UNKNOWN");
    expect(closed1.reviewStatus).toBe("PENDING");
    expect(closed1.reviewReason).toBe("UNKNOWN_END");

    // Trip 2: starts at 1050 -> caps Trip 1's endKmUpperBound at 1050 (CL-7)
    const trip2 = await startTrip(db.prisma, ctx, { vehicleId: vehicle.id, startKm: 1050 }, { now: t2Start });
    await endTripUnknown(db.prisma, ctx, trip2.id, { now: new Date("2026-11-28T13:00:00.000Z") });

    // Trip 3: starts at 1120 -> caps Trip 2's endKmUpperBound at 1120 (Trip 1 stays 1050)
    const trip3 = await startTrip(db.prisma, ctx, { vehicleId: vehicle.id, startKm: 1120 }, { now: t3Start });
    await endTripUnknown(db.prisma, ctx, trip3.id, { now: new Date("2026-11-28T17:00:00.000Z") });

    // Trip 4: starts at 1200 -> caps Trip 3's endKmUpperBound at 1200
    await startTrip(db.prisma, ctx, { vehicleId: vehicle.id, startKm: 1200 }, { now: t4Start });

    const [r1, r2, r3] = await Promise.all([
      db.prisma.trip.findUnique({ where: { id: trip1.id } }),
      db.prisma.trip.findUnique({ where: { id: trip2.id } }),
      db.prisma.trip.findUnique({ where: { id: trip3.id } }),
    ]);
    expect(r1?.endKmUpperBound).toBe(1050);
    expect(r2?.endKmUpperBound).toBe(1120);
    expect(r3?.endKmUpperBound).toBe(1200);
  }, 15_000);

  it("CL-2 CL-6 enforces endKmUpperBound on late driver closure without override", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 2000,
      currentOdometer: 2000,
    });

    const tStart = new Date("2026-11-28T06:00:00.000Z");
    const tLate = new Date(
      tStart.getTime() + (CONSTANTS_DEFAULTS.STALE_TRIP_HOURS + 2) * 60 * 60 * 1000,
    );

    const trip = await startTrip(db.prisma, makeCtx(driver), { vehicleId: vehicle.id, startKm: 2000 }, { now: tStart });
    // Simulate a known upper bound on this trip (e.g. from a fuel reading)
    await db.prisma.trip.update({
      where: { id: trip.id },
      data: { endKmUpperBound: 2080 },
    });

    await expect(
      endTrip(db.prisma, makeCtx(driver), trip.id, { endKm: 2090 }, { now: tLate }),
    ).rejects.toMatchObject({ code: "ODOMETER_OUT_OF_RANGE" });

    const closed = await endTrip(db.prisma, makeCtx(driver), trip.id, { endKm: 2075 }, { now: tLate });
    expect(closed.closureType).toBe("DRIVER_LATE");
    expect(closed.isVerified).toBe(false);
    expect(closed.reviewReason).toBe("LATE_CLOSURE");
  }, 15_000);

  it("CL-4 CL-6 supports adminCloseTrip with ESTIMATE/CONFIRMED, mandatory reason, and bound override", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 3000,
      currentOdometer: 3000,
    });

    const trip = await startTrip(db.prisma, makeCtx(driver), { vehicleId: vehicle.id, startKm: 3000 });
    await db.prisma.trip.update({ where: { id: trip.id }, data: { endKmUpperBound: 3100 } });

    await expect(
      adminCloseTrip(db.prisma, makeCtx(admin), trip.id, {
        endKm: 3050,
        kind: "ESTIMATE",
        reason: "   ",
      }),
    ).rejects.toMatchObject({ code: "REASON_REQUIRED" });

    await expect(
      adminCloseTrip(db.prisma, makeCtx(admin), trip.id, {
        endKm: 3120,
        kind: "CONFIRMED",
        reason: "Driver left early",
      }),
    ).rejects.toMatchObject({ code: "ODOMETER_OUT_OF_RANGE" });

    const closed = await adminCloseTrip(db.prisma, makeCtx(admin), trip.id, {
      endKm: 3120,
      kind: "ESTIMATE",
      reason: "Estimated from next morning check",
      overrideBound: true,
    });
    expect(closed.closureType).toBe("ADMIN");
    expect(closed.endKmSource).toBe("ADMIN_ESTIMATE");
    expect(closed.isVerified).toBe(false);
    expect(closed.reviewStatus).toBe("RESOLVED");
  }, 15_000);

  it("CL-8 TR-7 TR-8 resolves pending review, corrects closed trip, and voids trip with audit rows", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 4000,
      currentOdometer: 4000,
    });

    const trip = await startTrip(db.prisma, makeCtx(driver), { vehicleId: vehicle.id, startKm: 4000 });
    await endTripUnknown(db.prisma, makeCtx(driver), trip.id);
    await db.prisma.trip.update({ where: { id: trip.id }, data: { endKmUpperBound: 4150 } });

    // CL-8 resolve review
    await expect(
      resolveTripReview(db.prisma, makeCtx(admin), trip.id, { endKm: 4160, note: "Above bound" }),
    ).rejects.toMatchObject({ code: "ODOMETER_OUT_OF_RANGE" });

    const resolved = await resolveTripReview(db.prisma, makeCtx(admin), trip.id, {
      endKm: 4120,
      note: "Verified against pump receipt",
    });
    expect(resolved.isVerified).toBe(true);
    expect(resolved.reviewStatus).toBe("RESOLVED");
    expect(resolved.distanceKm).toBe(120);

    // TR-7 correctTrip
    const corrected = await correctTrip(db.prisma, makeCtx(admin), trip.id, {
      endKm: 4130,
      reason: "Typo on receipt",
    });
    expect(corrected.distanceKm).toBe(130);

    // TR-8 voidTrip
    const voided = await voidTrip(db.prisma, makeCtx(admin), trip.id, {
      reason: "Duplicate test entry",
    });
    expect(voided.voidedAt).not.toBeNull();

    const audits = await db.prisma.auditLog.findMany({
      where: { entityId: trip.id },
      orderBy: { createdAt: "asc" },
    });
    expect(audits.map((a) => a.action)).toEqual([
      "TRIP_STARTED",
      "TRIP_CLOSED",
      "TRIP_REVIEW_RESOLVED",
      "TRIP_CORRECTED",
      "TRIP_VOIDED",
    ]);
  }, 15_000);

  it("CL-10 TR-8 summarizes verified, unverified, and unresolved distance buckets excluding voided trips", () => {
    const summary = summarizeTripBuckets([
      { distanceKm: 150, isVerified: true, endKmUpperBound: null, voidedAt: null },
      { distanceKm: 45, isVerified: false, endKmUpperBound: 1200, voidedAt: null },
      { distanceKm: null, isVerified: false, endKmUpperBound: 50, voidedAt: null },
      { distanceKm: null, isVerified: false, endKmUpperBound: null, voidedAt: null },
      { distanceKm: 999, isVerified: true, endKmUpperBound: null, voidedAt: new Date() },
    ]);

    expect(summary).toEqual({
      verifiedKm: 150,
      unverifiedKm: 45,
      unresolvedCount: 2,
      unresolvedUpperBoundKm: 50,
      unresolvedTripsWithNoBound: 1,
    });
  });
});
