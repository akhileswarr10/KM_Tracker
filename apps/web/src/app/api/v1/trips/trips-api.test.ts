import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import {
  createActiveTripHandler,
  createEndTripHandler,
  createGetTripHandler,
  createListTripsHandler,
  createStartTripHandler,
} from "@/lib/api/trip-handlers";
import { createAvailableVehiclesHandler } from "@/lib/api/vehicle-handlers";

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

describe("/api/v1/trips endpoints (bearer-only, no cookies, idempotency)", () => {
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

  it("supports bearer-only start -> available seam -> active -> list -> get -> end with driver isolation", async () => {
    const passHash = await hashPassword("driver-pass-123");
    const driverA = await createUser(db.prisma, {
      loginId: "trip-driver-a",
      name: "Driver A",
      role: "DRIVER",
      passwordHash: passHash,
      mustChangePassword: false,
    });
    await createUser(db.prisma, {
      loginId: "trip-driver-b",
      name: "Driver B",
      role: "DRIVER",
      passwordHash: passHash,
      mustChangePassword: false,
    });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 10000,
      currentOdometer: 10000,
    });

    const tokenA = await loginBearer(db, "trip-driver-a", "driver-pass-123");
    const tokenB = await loginBearer(db, "trip-driver-b", "driver-pass-123");

    const availableHandler = createAvailableVehiclesHandler(db.prisma);
    const startHandler = createStartTripHandler(db.prisma);
    const activeHandler = createActiveTripHandler(db.prisma);
    const listHandler = createListTripsHandler(db.prisma);
    const getHandler = createGetTripHandler(db.prisma);
    const endHandler = createEndTripHandler(db.prisma);

    // 1. Before trip: vehicle inUse is false
    const availBefore = await availableHandler(
      new NextRequest("http://localhost:3000/api/v1/vehicles/available", {
        headers: { authorization: `Bearer ${tokenA}` },
      }),
    );
    expect(availBefore.status).toBe(200);
    const availBeforeJson = (await availBefore.json()) as {
      data: Array<{ id: string; inUse: boolean; activeTripSummary: unknown }>;
    };
    expect(availBeforeJson.data[0]?.inUse).toBe(false);
    expect(availBeforeJson.data[0]?.activeTripSummary).toBeNull();

    // 2. Start trip (bearer-only, no cookies)
    const startRes = await startHandler(
      new NextRequest("http://localhost:3000/api/v1/trips", {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokenA}`,
          "idempotency-key": randomUUID(),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          startKm: 10000,
          destination: "Thrissur",
        }),
      }),
    );
    expect(startRes.status).toBe(201);
    const startJson = (await startRes.json()) as { data: { id: string; status: string } };
    const tripId = startJson.data.id;
    expect(startJson.data.status).toBe("ACTIVE");

    // 3. Vehicle seam now reports inUse: true and activeTripSummary
    const availDuring = await availableHandler(
      new NextRequest("http://localhost:3000/api/v1/vehicles/available", {
        headers: { authorization: `Bearer ${tokenB}` },
      }),
    );
    const availDuringJson = (await availDuring.json()) as {
      data: Array<{
        id: string;
        inUse: boolean;
        activeTripSummary: { tripId: string; driverId: string; driverName: string } | null;
      }>;
    };
    expect(availDuringJson.data[0]?.inUse).toBe(true);
    expect(availDuringJson.data[0]?.activeTripSummary?.tripId).toBe(tripId);
    expect(availDuringJson.data[0]?.activeTripSummary?.driverId).toBe(driverA.id);

    // 4. GET /trips/active returns the active trip for A and null for B
    const activeA = await activeHandler(
      new NextRequest("http://localhost:3000/api/v1/trips/active", {
        headers: { authorization: `Bearer ${tokenA}` },
      }),
    );
    const activeAJson = (await activeA.json()) as { data: { id: string } | null };
    expect(activeAJson.data?.id).toBe(tripId);

    const activeB = await activeHandler(
      new NextRequest("http://localhost:3000/api/v1/trips/active", {
        headers: { authorization: `Bearer ${tokenB}` },
      }),
    );
    const activeBJson = (await activeB.json()) as { data: null };
    expect(activeBJson.data).toBeNull();

    // 5. Driver isolation on GET /trips and GET /trips/:id
    const listB = await listHandler(
      new NextRequest("http://localhost:3000/api/v1/trips", {
        headers: { authorization: `Bearer ${tokenB}` },
      }),
    );
    const listBJson = (await listB.json()) as { data: unknown[]; meta: { total: number } };
    expect(listBJson.data.length).toBe(0);
    expect(listBJson.meta.total).toBe(0);

    const getB = await getHandler(
      new NextRequest(`http://localhost:3000/api/v1/trips/${tripId}`, {
        headers: { authorization: `Bearer ${tokenB}` },
      }),
      { params: Promise.resolve({ id: tripId }) },
    );
    expect(getB.status).toBe(403);

    const getA = await getHandler(
      new NextRequest(`http://localhost:3000/api/v1/trips/${tripId}`, {
        headers: { authorization: `Bearer ${tokenA}` },
      }),
      { params: Promise.resolve({ id: tripId }) },
    );
    expect(getA.status).toBe(200);

    // 6. End trip
    const endRes = await endHandler(
      new NextRequest(`http://localhost:3000/api/v1/trips/${tripId}/end`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokenA}`,
          "idempotency-key": randomUUID(),
          "content-type": "application/json",
        },
        body: JSON.stringify({ endKm: 10085 }),
      }),
      { params: Promise.resolve({ id: tripId }) },
    );
    expect(endRes.status).toBe(200);
    const endJson = (await endRes.json()) as {
      data: { status: string; distanceKm: number };
    };
    expect(endJson.data.status).toBe("CLOSED");
    expect(endJson.data.distanceKm).toBe(85);

    // 7. Paginated GET /trips for A shows 1 trip
    const listA = await listHandler(
      new NextRequest("http://localhost:3000/api/v1/trips?page=1&pageSize=10", {
        headers: { authorization: `Bearer ${tokenA}` },
      }),
    );
    const listAJson = (await listA.json()) as {
      data: Array<{ id: string }>;
      meta: { page: number; pageSize: number; total: number };
    };
    expect(listAJson.data.length).toBe(1);
    expect(listAJson.meta).toEqual({ page: 1, pageSize: 10, total: 1 });
  }, 15_000);

  it("handles Idempotency-Key replay, IDEMPOTENCY_CONFLICT, and simulated lost response retry", async () => {
    const passHash = await hashPassword("idem-driver-123");
    await createUser(db.prisma, {
      loginId: "trip-idem-driver",
      role: "DRIVER",
      passwordHash: passHash,
      mustChangePassword: false,
    });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 5000,
      currentOdometer: 5000,
    });
    const token = await loginBearer(db, "trip-idem-driver", "idem-driver-123");
    const startHandler = createStartTripHandler(db.prisma);

    const idemKey = randomUUID();
    const bodyText = JSON.stringify({
      vehicleId: vehicle.id,
      startKm: 5000,
      destination: "Kottayam",
    });

    // Simulate lost response: send request, drop/ignore response
    await startHandler(
      new NextRequest("http://localhost:3000/api/v1/trips", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: bodyText,
      }),
    );

    // Retry with identical Idempotency-Key and body -> gets stored 201 response, only 1 trip created
    const retryRes = await startHandler(
      new NextRequest("http://localhost:3000/api/v1/trips", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: bodyText,
      }),
    );
    expect(retryRes.status).toBe(201);
    const retryJson = (await retryRes.json()) as { data: { id: string; startKm: number } };
    expect(retryJson.data.startKm).toBe(5000);

    const tripCount = await db.prisma.trip.count();
    expect(tripCount).toBe(1);

    // Same Idempotency-Key with different body -> 409 IDEMPOTENCY_CONFLICT
    const conflictRes = await startHandler(
      new NextRequest("http://localhost:3000/api/v1/trips", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "idempotency-key": idemKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          vehicleId: vehicle.id,
          startKm: 5010,
          destination: "Kollam",
        }),
      }),
    );
    expect(conflictRes.status).toBe(409);
    const conflictJson = (await conflictRes.json()) as { error: { code: string } };
    expect(conflictJson.error.code).toBe("IDEMPOTENCY_CONFLICT");
  }, 15_000);
});
