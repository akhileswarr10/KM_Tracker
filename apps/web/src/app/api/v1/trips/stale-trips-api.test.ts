import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import {
  createActiveTripHandler,
  createEndTripUnknownHandler,
  createStaleTripsHandler,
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

describe("Stale trips and end-unknown API endpoints (bearer-only)", () => {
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

  it("AL-1 / CL-3: active trip reports isStale, stale endpoint is admin-only, and end-unknown closes idempotently", async () => {
    const passHash = await hashPassword("pass-123456");
    await createUser(db.prisma, {
      loginId: "admin_stale",
      passwordHash: passHash,
      role: "ADMIN",
    });
    const driver = await createUser(db.prisma, {
      loginId: "driver_stale",
      passwordHash: passHash,
      role: "DRIVER",
    });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const staleStart = new Date(Date.now() - 20 * 60 * 60 * 1000);
    const trip = await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 1000,
        startedAt: staleStart,
        status: "ACTIVE",
      },
    });

    const adminToken = await loginBearer(db, "admin_stale", "pass-123456");
    const driverToken = await loginBearer(db, "driver_stale", "pass-123456");

    const activeHandler = createActiveTripHandler(db.prisma);
    const staleHandler = createStaleTripsHandler(db.prisma);
    const endUnknownHandler = createEndTripUnknownHandler(db.prisma);

    // Driver gets isStale: true on /trips/active
    const activeRes = await activeHandler(
      new NextRequest("http://localhost:3000/api/v1/trips/active", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(activeRes.status).toBe(200);
    const activeJson = (await activeRes.json()) as {
      data: { id: string; isStale: boolean };
    };
    expect(activeJson.data.id).toBe(trip.id);
    expect(activeJson.data.isStale).toBe(true);

    // Driver cannot read /trips/stale
    const driverStaleRes = await staleHandler(
      new NextRequest("http://localhost:3000/api/v1/trips/stale", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverStaleRes.status).toBe(403);

    // Admin sees 1 stale trip
    const adminStaleRes = await staleHandler(
      new NextRequest("http://localhost:3000/api/v1/trips/stale", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(adminStaleRes.status).toBe(200);
    const staleJson = (await adminStaleRes.json()) as {
      data: {
        items: Array<{ id: string }>;
        counts: { staleTripsCount: number; pendingReviewsCount: number };
      };
    };
    expect(staleJson.data.items).toHaveLength(1);
    expect(staleJson.data.counts.staleTripsCount).toBe(1);

    // Driver closes via end-unknown ("I don't remember") with Idempotency-Key
    const idemKey = randomUUID();
    const endRes = await endUnknownHandler(
      new NextRequest(`http://localhost:3000/api/v1/trips/${trip.id}/end-unknown`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${driverToken}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: trip.id }) },
    );
    expect(endRes.status).toBe(200);
    const endJson = (await endRes.json()) as {
      data: { status: string; endKm: number | null; reviewStatus: string };
    };
    expect(endJson.data.status).toBe("CLOSED");
    expect(endJson.data.endKm).toBeNull();
    expect(endJson.data.reviewStatus).toBe("PENDING");

    // Replay with same Idempotency-Key returns same 200 response
    const replayRes = await endUnknownHandler(
      new NextRequest(`http://localhost:3000/api/v1/trips/${trip.id}/end-unknown`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${driverToken}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: trip.id }) },
    );
    expect(replayRes.status).toBe(200);
  }, 30_000);
});
