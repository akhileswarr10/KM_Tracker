import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { getConfig } from "../config";
import { AppError } from "../errors";
import {
  endTrip,
  getActiveTrip,
  getAdminHomeCounts,
  isTripStale,
  listStaleActiveTrips,
  startTrip,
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

describe("stale active trips threshold (STALE_TRIP_HOURS, AL-1)", () => {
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

  it("STALE_TRIP_HOURS: isTripStale handles just before, exactly at, and just after threshold", () => {
    const staleHours = getConfig().STALE_TRIP_HOURS;
    const now = new Date("2026-02-01T20:00:00.000Z");
    const thresholdMs = staleHours * 60 * 60 * 1000;

    const justBefore = new Date(now.getTime() - thresholdMs + 1_000);
    const exactBoundary = new Date(now.getTime() - thresholdMs);
    const justAfter = new Date(now.getTime() - thresholdMs - 1_000);

    expect(isTripStale(justBefore, now)).toBe(false);
    expect(isTripStale(exactBoundary, now)).toBe(false);
    expect(isTripStale(justAfter, now)).toBe(true);
  });

  it("AL-1 / STALE_TRIP_HOURS: listStaleActiveTrips and getAdminHomeCounts filter strictly older than STALE_TRIP_HOURS", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driverBefore = await createUser(db.prisma, { role: "DRIVER" });
    const driverExact = await createUser(db.prisma, { role: "DRIVER" });
    const driverAfter = await createUser(db.prisma, { role: "DRIVER" });
    const driverClosed = await createUser(db.prisma, { role: "DRIVER" });

    const v1 = await createVehicle(db.prisma, { initialOdometer: 1000, currentOdometer: 1000 });
    const v2 = await createVehicle(db.prisma, { initialOdometer: 2000, currentOdometer: 2000 });
    const v3 = await createVehicle(db.prisma, { initialOdometer: 3000, currentOdometer: 3000 });
    const v4 = await createVehicle(db.prisma, { initialOdometer: 4000, currentOdometer: 4000 });

    const staleHours = getConfig().STALE_TRIP_HOURS;
    const now = new Date("2026-02-01T20:00:00.000Z");
    const thresholdMs = staleHours * 60 * 60 * 1000;

    const justBefore = new Date(now.getTime() - thresholdMs + 1_000);
    const exactBoundary = new Date(now.getTime() - thresholdMs);
    const justAfter = new Date(now.getTime() - thresholdMs - 1_000);
    const olderClosedStart = new Date(now.getTime() - thresholdMs - 3_600_000);

    await startTrip(
      db.prisma,
      makeCtx(driverBefore),
      { vehicleId: v1.id, startKm: 1000 },
      { now: justBefore },
    );
    await startTrip(
      db.prisma,
      makeCtx(driverExact),
      { vehicleId: v2.id, startKm: 2000 },
      { now: exactBoundary },
    );
    const staleTrip = await startTrip(
      db.prisma,
      makeCtx(driverAfter),
      { vehicleId: v3.id, startKm: 3000 },
      { now: justAfter },
    );

    // Closed late trip -> not ACTIVE, but creates 1 PENDING review
    const closedTrip = await startTrip(
      db.prisma,
      makeCtx(driverClosed),
      { vehicleId: v4.id, startKm: 4000 },
      { now: olderClosedStart },
    );
    await endTrip(db.prisma, makeCtx(driverClosed), closedTrip.id, { endKm: 4050 }, { now });

    const staleTrips = await listStaleActiveTrips(db.prisma, makeCtx(admin), { now });
    expect(staleTrips).toHaveLength(1);
    expect(staleTrips[0]?.id).toBe(staleTrip.id);

    const counts = await getAdminHomeCounts(db.prisma, makeCtx(admin), { now });
    expect(counts.staleTripsCount).toBe(1);
    expect(counts.pendingReviewsCount).toBe(1);

    const activeForStaleDriver = await getActiveTrip(db.prisma, makeCtx(driverAfter), { now });
    expect(activeForStaleDriver?.isStale).toBe(true);

    const activeForExactDriver = await getActiveTrip(db.prisma, makeCtx(driverExact), { now });
    expect(activeForExactDriver?.isStale).toBe(false);

    await expect(listStaleActiveTrips(db.prisma, makeCtx(driverAfter), { now })).rejects.toThrow(
      AppError,
    );
  }, 30_000);
});
