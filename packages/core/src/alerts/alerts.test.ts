import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";
import { evaluateAlerts } from "./evaluator";
import { runAlertsJob } from "./job";
import { listNotifications, markNotificationRead } from "./notifications";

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

describe("alerts evaluator, job, and notifications (AL-1, AL-2, MN-2)", () => {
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

  it("evaluateAlerts handles 30/7/0 expiry thresholds, service due, stale trips, pending reviews, and anomalies", () => {
    const now = new Date("2026-06-01T06:00:00.000Z"); // 2026-06-01 11:30 IST
    const alerts = evaluateAlerts({
      now,
      vehicles: [
        {
          id: "v1",
          registrationNo: "KL07AA1001",
          name: "Bolero",
          currentOdometer: 19600,
          insuranceExpiry: new Date("2026-06-08T00:00:00.000Z"), // 7 days
          pucExpiry: new Date("2026-07-02T00:00:00.000Z"), // 31 days -> no alert
          latestMaintenance: {
            id: "m1",
            type: "Oil change",
            nextServiceKm: 20000, // 19600 >= 19500 -> due soon
            nextServiceDate: null,
          },
        },
      ],
      activeTrips: [
        {
          id: "t1",
          vehicleId: "v1",
          registrationNo: "KL07AA1001",
          driverId: "d1",
          driverName: "Raju",
          startedAt: new Date(now.getTime() - 18 * 60 * 60 * 1000), // 18h > 16h
        },
      ],
      reviewOrAnomalyTrips: [
        {
          id: "t2",
          vehicleId: "v1",
          registrationNo: "KL07AA1001",
          driverName: "Raju",
          distanceKm: 650,
          reviewStatus: "PENDING",
          reviewReason: "LARGE_DISTANCE",
        },
      ],
    });

    const keys = alerts.map((a) => a.dedupeKey);
    expect(keys).toContain("DOC_EXPIRY:INSURANCE:v1:7");
    expect(keys).not.toContain("DOC_EXPIRY:PUC:v1:30");
    expect(keys).toContain("SERVICE_DUE:v1");
    expect(keys).toContain("STALE_TRIP:ADMIN:t1");
    expect(keys).toContain("STALE_TRIP:DRIVER:t1");
    expect(keys).toContain("TRIP_REVIEW:t2");
    expect(keys).toContain("ANOMALY_TRIP:t2");
  });

  it("runAlertsJob is idempotent across runs, fans out per admin, and clears alert when insurance is renewed", async () => {
    const admin1 = await createUser(db.prisma, { role: "ADMIN", name: "Admin 1" });
    const admin2 = await createUser(db.prisma, { role: "ADMIN", name: "Admin 2" });
    const driver = await createUser(db.prisma, { role: "DRIVER", name: "Driver 1" });
    const now = new Date("2026-06-01T06:00:00.000Z");

    const vehicle = await createVehicle(db.prisma, {
      registrationNo: "KL07CC3003",
      currentOdometer: 10000,
    });
    await db.prisma.vehicle.update({
      where: { id: vehicle.id },
      data: { insuranceExpiry: new Date("2026-06-05T00:00:00.000Z") }, // 4 days -> threshold 7
    });

    await db.prisma.trip.create({
      data: {
        vehicleId: vehicle.id,
        driverId: driver.id,
        startKm: 10000,
        startedAt: new Date(now.getTime() - 20 * 60 * 60 * 1000),
        status: "ACTIVE",
      },
    });

    // First run: 2 admin alerts (insurance + stale) x 2 admins + 1 driver stale alert = 5 rows
    const first = await runAlertsJob(db.prisma, now);
    expect(first.createdCount).toBe(5);
    expect(first.resolvedCount).toBe(0);

    // Second run: zero duplicates created
    const second = await runAlertsJob(db.prisma, now);
    expect(second.createdCount).toBe(0);
    expect(second.resolvedCount).toBe(0);

    // Renew insurance to 1 year later -> insurance alert cleared for both admins (resolvedCount = 2)
    await db.prisma.vehicle.update({
      where: { id: vehicle.id },
      data: { insuranceExpiry: new Date("2027-06-05T00:00:00.000Z") },
    });

    const third = await runAlertsJob(db.prisma, now);
    expect(third.createdCount).toBe(0);
    expect(third.resolvedCount).toBe(2);

    const admin1Notifs = await listNotifications(db.prisma, makeCtx(admin1));
    const admin2Notifs = await listNotifications(db.prisma, makeCtx(admin2));
    const driverNotifs = await listNotifications(db.prisma, makeCtx(driver));

    expect(admin1Notifs.unreadCount).toBe(1);
    expect(admin2Notifs.unreadCount).toBe(1);
    expect(driverNotifs.unreadCount).toBe(1);
    expect(driverNotifs.items[0]!.type).toBe("STALE_TRIP");

    // Driver marks own notification read; cannot mark admin's notification
    const marked = await markNotificationRead(
      db.prisma,
      makeCtx(driver),
      driverNotifs.items[0]!.id,
    );
    expect(marked.readAt).not.toBeNull();

    await expect(
      markNotificationRead(db.prisma, makeCtx(driver), admin1Notifs.items[0]!.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);
  }, 20_000);
});
