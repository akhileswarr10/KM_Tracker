import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { createLoginHandler } from "@/lib/api/auth-handlers";
import { createExportTripsCsvHandler } from "@/lib/api/export-handlers";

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

describe("GET /api/v1/exports/trips.csv (bearer-only)", () => {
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

  it("streams CSV with escaped formula cells for admin and rejects driver with 403", async () => {
    const passHash = await hashPassword("pass-123456");
    await createUser(db.prisma, {
      loginId: "admin_csv",
      passwordHash: passHash,
      role: "ADMIN",
    });
    const driver = await createUser(db.prisma, {
      loginId: "driver_csv",
      passwordHash: passHash,
      role: "DRIVER",
    });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1050,
    });

    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 1000,
        endKm: 1050,
        distanceKm: 50,
        startedAt: new Date("2026-02-10T08:00:00.000Z"),
        endedAt: new Date("2026-02-10T09:00:00.000Z"),
        status: "CLOSED",
        closureType: "DRIVER_LIVE",
        closedById: driver.id,
        endKmSource: "DRIVER_LIVE",
        isVerified: true,
        reviewStatus: "NONE",
        destination: "=1+1",
      },
    });

    const adminToken = await loginBearer(db, "admin_csv", "pass-123456");
    const driverToken = await loginBearer(db, "driver_csv", "pass-123456");

    const exportHandler = createExportTripsCsvHandler(db.prisma);

    const driverRes = await exportHandler(
      new NextRequest("http://localhost:3000/api/v1/exports/trips.csv", {
        headers: { authorization: `Bearer ${driverToken}` },
      }),
    );
    expect(driverRes.status).toBe(403);

    const adminRes = await exportHandler(
      new NextRequest("http://localhost:3000/api/v1/exports/trips.csv", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(adminRes.status).toBe(200);
    expect(adminRes.headers.get("content-type")).toContain("text/csv");

    const csvText = await adminRes.text();
    expect(csvText).toContain("Trip ID,Vehicle,Vehicle Name");
    expect(csvText).toContain("'=1+1");
  }, 30_000);
});
