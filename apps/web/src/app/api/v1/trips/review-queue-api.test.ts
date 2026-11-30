import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import {
  createBulkConfirmReviewsHandler,
  createCorrectTripHandler,
  createResolveReviewHandler,
  createReviewQueueHandler,
  createVoidTripHandler,
} from "@/lib/api/trip-handlers";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

async function loginBearer(db: TestDbContext, loginId: string, password: string): Promise<string> {
  const loginHandler = createLoginHandler(db.prisma, TEST_SECRET);
  const res = await loginHandler(
    new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ loginId, password, client: "mobile" }),
    }),
  );
  const json = (await res.json()) as { data: { token: string } };
  return json.data.token;
}

describe("Admin review queue API endpoints (bearer-only)", () => {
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

  it("TR-6 / CL-8 / TR-7 / TR-8 / AU-1: admin lists review queue, resolves, corrects, voids, and bulk-confirms; driver gets 403", async () => {
    const passHash = await hashPassword("pass-123456");
    const admin = await createUser(db.prisma, {
      loginId: "admin_rq",
      passwordHash: passHash,
      role: "ADMIN",
    });
    const driver = await createUser(db.prisma, {
      loginId: "driver_rq",
      passwordHash: passHash,
      role: "DRIVER",
    });

    const vehicle = await createVehicle(db.prisma, { initialOdometer: 5000, currentOdometer: 5000 });

    const pendingTrip = await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 5000,
        endKm: 5120,
        endKmUpperBound: 5120,
        endKmSource: "NEXT_TRIP_START",
        startedAt: new Date("2026-01-10T08:00:00.000Z"),
        endedAt: new Date("2026-01-10T11:00:00.000Z"),
        status: "CLOSED",
        isVerified: false,
        reviewStatus: "PENDING",
        reviewReason: "NEXT_DRIVER_CLOSURE",
      },
    });

    const secondPendingTrip = await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 5120,
        endKm: 5200,
        endKmUpperBound: 5200,
        endKmSource: "NEXT_TRIP_START",
        startedAt: new Date("2026-01-11T08:00:00.000Z"),
        endedAt: new Date("2026-01-11T10:00:00.000Z"),
        status: "CLOSED",
        isVerified: false,
        reviewStatus: "PENDING",
        reviewReason: "NEXT_DRIVER_CLOSURE",
      },
    });

    const adminToken = await loginBearer(db, "admin_rq", "pass-123456");
    const driverToken = await loginBearer(db, "driver_rq", "pass-123456");

    const reviewQueueHandler = createReviewQueueHandler(db.prisma);
    const resolveHandler = createResolveReviewHandler(db.prisma);
    const correctHandler = createCorrectTripHandler(db.prisma);
    const voidHandler = createVoidTripHandler(db.prisma);
    const bulkConfirmHandler = createBulkConfirmReviewsHandler(db.prisma);

    // Driver cannot access review-queue
    const driverForbiddenRes = await reviewQueueHandler(
      new NextRequest("http://localhost:3000/api/v1/trips/review-queue", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverForbiddenRes.status).toBe(403);

    // Admin fetches review queue
    const queueRes = await reviewQueueHandler(
      new NextRequest("http://localhost:3000/api/v1/trips/review-queue", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(queueRes.status).toBe(200);
    const queueJson = (await queueRes.json()) as {
      data: {
        items: Array<{ id: string }>;
        bulkSummary: { count: number; totalKm: number };
      };
    };
    expect(queueJson.data.items).toHaveLength(2);
    expect(queueJson.data.bulkSummary.count).toBe(2);
    expect(queueJson.data.bulkSummary.totalKm).toBe(200);

    // Bulk confirm only the first trip
    const bulkRes = await bulkConfirmHandler(
      new NextRequest("http://localhost:3000/api/v1/trips/review-queue/bulk-confirm", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          tripIds: [pendingTrip.id],
          note: "Matched handover odometer",
        }),
      }),
    );
    expect(bulkRes.status).toBe(200);
    const bulkJson = (await bulkRes.json()) as {
      data: { confirmedCount: number; totalKm: number };
    };
    expect(bulkJson.data.confirmedCount).toBe(1);
    expect(bulkJson.data.totalKm).toBe(120);

    // Resolve the second pending trip via resolve-review
    const resolveRes = await resolveHandler(
      new NextRequest(`http://localhost:3000/api/v1/trips/${secondPendingTrip.id}/resolve-review`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          endKm: 5200,
          note: "Verified against logbook",
        }),
      }),
      { params: Promise.resolve({ id: secondPendingTrip.id }) },
    );
    expect(resolveRes.status).toBe(200);

    // Correct the first trip
    const correctRes = await correctHandler(
      new NextRequest(`http://localhost:3000/api/v1/trips/${pendingTrip.id}/correct`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          endKm: 5115,
          reason: "Typo on handover reading",
        }),
      }),
      { params: Promise.resolve({ id: pendingTrip.id }) },
    );
    expect(correctRes.status).toBe(200);
    const correctJson = (await correctRes.json()) as { data: { endKm: number } };
    expect(correctJson.data.endKm).toBe(5115);

    // Void the second trip
    const voidRes = await voidHandler(
      new NextRequest(`http://localhost:3000/api/v1/trips/${secondPendingTrip.id}/void`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          reason: "Duplicate test entry",
        }),
      }),
      { params: Promise.resolve({ id: secondPendingTrip.id }) },
    );
    expect(voidRes.status).toBe(200);
    const voidJson = (await voidRes.json()) as {
      data: { voidedAt: string | null; voidReason: string | null };
    };
    expect(voidJson.data.voidedAt).not.toBeNull();
    expect(voidJson.data.voidReason).toBe("Duplicate test entry");

    const auditCount = await db.prisma.auditLog.count({
      where: { actorId: admin.id },
    });
    expect(auditCount).toBeGreaterThanOrEqual(4);
  }, 30_000);
});
