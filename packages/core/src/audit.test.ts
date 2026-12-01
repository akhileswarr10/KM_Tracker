import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import { audit, listAuditLogs } from "./audit";
import { hashPassword, login, type ServiceContext } from "./auth";
import { createExpense, updateExpense, voidExpense } from "./expenses";
import { createFuelRecord, updateFuelRecord, voidFuelRecord } from "./fuel";
import { createManualHandover } from "./handovers";
import { reportVehicleIssue, updateIssueStatus } from "./issues";
import { createMaintenanceRecord, updateMaintenanceRecord } from "./maintenance";
import {
  correctTrip,
  endTrip,
  resolveTripReview,
  startTrip,
  voidTrip,
} from "./trips";
import {
  createUserAccount,
  deactivateUserAccount,
  resetUserPassword,
  updateUserAccount,
} from "./users";
import {
  correctVehicleOdometer,
  createVehicle as createVehicleService,
  deactivateVehicle,
  updateVehicle,
} from "./vehicles";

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

/**
 * Parse every audited action listed in docs/BUSINESS_RULES.md AU-1.
 * Expands slash-grouped tokens (e.g. USER_CREATED/UPDATED/DEACTIVATED).
 */
function parseAu1ActionsFromDocs(): string[] {
  const docPath = resolve(__dirname, "../../../docs/BUSINESS_RULES.md");
  const raw = readFileSync(docPath, "utf8");
  const match = /- AU-1 Audited actions:([\s\S]*?)\n- AU-2/.exec(raw);
  if (!match?.[1]) {
    throw new Error("Could not find AU-1 Audited actions in docs/BUSINESS_RULES.md");
  }
  const cleaned = match[1]
    .replace(/\([^)]*\)/g, "")
    .replace(/\r?\n/g, " ")
    .replace(/\.$/, "");

  const actions: string[] = [];
  for (const part of cleaned.split(",")) {
    const token = part.trim();
    if (!token) continue;
    const segments = token.split("/").map((s) => s.trim());
    const first = segments[0]!;
    actions.push(first);
    if (segments.length > 1) {
      const prefix = first.slice(0, first.indexOf("_") + 1);
      for (const suffix of segments.slice(1)) {
        actions.push(`${prefix}${suffix}`);
      }
    }
  }
  return actions;
}

const FORBIDDEN_SECRET_KEYS = new Set([
  "passwordHash",
  "password",
  "tokenHash",
  "token",
  "secret",
  "sessionSecret",
]);

function assertNoSecretsInJson(value: unknown, path = "root"): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoSecretsInJson(item, `${path}[${idx}]`));
    return;
  }
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_SECRET_KEYS.has(key)) {
      throw new Error(`Secret key "${key}" leaked into audit JSON at ${path}.${key}`);
    }
    assertNoSecretsInJson(val, `${path}.${key}`);
  }
}

describe("audit viewer, AU-1 coverage, secret redaction, and AU-4 atomicity", () => {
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

  it("AU-1: every action in docs/BUSINESS_RULES.md is wired, writes an audit row, and never leaks secrets", async () => {
    const au1Actions = parseAu1ActionsFromDocs();
    expect(au1Actions.length).toBeGreaterThanOrEqual(25);

    const pwHash = await hashPassword("Pass@1234");
    const admin = await createUser(db.prisma, {
      loginId: "audit_admin",
      role: "ADMIN",
      name: "Audit Admin",
      passwordHash: pwHash,
    });
    const driver = await createUser(db.prisma, {
      loginId: "audit_driver",
      role: "DRIVER",
      name: "Audit Driver",
      passwordHash: pwHash,
    });
    const adminCtx = makeCtx(admin);
    const driverCtx = makeCtx(driver);

    // 1. LOGIN_FAILED
    await expect(
      login(
        {
          prisma: db.prisma,
          rateLimitSecret: "test-session-secret-must-be-at-least-32-chars",
        },
        {
          requestId: "req-login-fail",
        },
        {
          loginId: "audit_driver",
          password: "wrong-password",
          client: "WEB",
        },
      ),
    ).rejects.toThrow();

    // 2-5. USER_CREATED, USER_UPDATED, PASSWORD_RESET, USER_DEACTIVATED
    const createdUser = await createUserAccount(db.prisma, adminCtx, {
      loginId: "temp_driver",
      name: "Temp Driver",
      role: "DRIVER",
    });
    await updateUserAccount(db.prisma, adminCtx, createdUser.user.id, {
      name: "Temp Driver Updated",
    });
    await resetUserPassword(db.prisma, adminCtx, createdUser.user.id);
    await deactivateUserAccount(db.prisma, adminCtx, createdUser.user.id);

    // 6-9. VEHICLE_CREATED, VEHICLE_UPDATED, ODOMETER_CORRECTED, VEHICLE_DEACTIVATED
    const veh = await createVehicleService(db.prisma, adminCtx, {
      registrationNo: "KL07AU1001",
      name: "Audit Van",
      brand: "Tata",
      model: "Ace",
      type: "LCV",
      fuelType: "DIESEL",
      initialOdometer: 1000,
    });
    await updateVehicle(db.prisma, adminCtx, veh.id, { name: "Audit Van Pro" });
    await correctVehicleOdometer(db.prisma, adminCtx, veh.id, {
      odometerKm: 1050,
      reason: "Cluster recalibration",
    });
    const vehInactive = await createVehicleService(db.prisma, adminCtx, {
      registrationNo: "KL07AU1002",
      name: "Retire Van",
      brand: "Tata",
      model: "Ace",
      type: "LCV",
      fuelType: "DIESEL",
      initialOdometer: 500,
    });
    await deactivateVehicle(db.prisma, adminCtx, vehInactive.id);

    // 10-14. TRIP_STARTED, TRIP_CLOSED, TRIP_CORRECTED, TRIP_REVIEW_RESOLVED, TRIP_VOIDED
    const trip1 = await startTrip(db.prisma, driverCtx, {
      vehicleId: veh.id,
      startKm: 1050,
    });
    await endTrip(db.prisma, driverCtx, trip1.id, {
      endKm: 1120,
    });
    await correctTrip(db.prisma, adminCtx, trip1.id, {
      endKm: 1125,
      reason: "Corrected digit",
    });

    // Late trip for TRIP_REVIEW_RESOLVED (close 24h after start so OD-2 timeline stays monotonic)
    const lateStart = new Date();
    const lateEnd = new Date(lateStart.getTime() + 24 * 60 * 60 * 1000);
    const lateTrip = await startTrip(
      db.prisma,
      driverCtx,
      { vehicleId: veh.id, startKm: 1125 },
      { now: lateStart },
    );
    await endTrip(
      db.prisma,
      driverCtx,
      lateTrip.id,
      { endKm: 1150 },
      { now: lateEnd },
    );
    await resolveTripReview(db.prisma, adminCtx, lateTrip.id, {
      endKm: 1150,
      note: "Verified by admin",
    });
    await voidTrip(db.prisma, adminCtx, trip1.id, {
      reason: "Duplicate entry",
    });

    // 15-17. FUEL_CREATED, FUEL_UPDATED, FUEL_VOIDED
    const fuelAt = new Date(lateEnd.getTime() + 60 * 60 * 1000);
    const fuel = await createFuelRecord(db.prisma, adminCtx, {
      vehicleId: veh.id,
      filledAt: fuelAt.toISOString(),
      odometerKm: 1150,
      litres: "20.000",
      pricePerLitre: "100.00",
      tankType: "FULL",
      atReserve: false,
    });
    await updateFuelRecord(db.prisma, adminCtx, fuel.id, {
      notes: "Updated fuel note",
    });
    await voidFuelRecord(db.prisma, adminCtx, fuel.id, {
      reason: "Entered wrong vehicle",
    });

    // 18-20. EXPENSE_CREATED, EXPENSE_UPDATED, EXPENSE_VOIDED
    const expDateStr = fuelAt.toISOString().slice(0, 10);
    const exp = await createExpense(db.prisma, adminCtx, {
      vehicleId: veh.id,
      category: "OTHER",
      amount: "250.00",
      expenseDate: expDateStr,
      description: "Toll",
    });
    await updateExpense(db.prisma, adminCtx, exp.id, {
      description: "Highway toll",
    });
    await voidExpense(db.prisma, adminCtx, exp.id, {
      reason: "Duplicate toll",
    });

    // 21-22. MAINTENANCE_CREATED, MAINTENANCE_UPDATED
    const maintDateStr = new Date(fuelAt.getTime() + 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const maint = await createMaintenanceRecord(db.prisma, adminCtx, {
      vehicleId: veh.id,
      type: "Oil change",
      serviceDate: maintDateStr,
      odometerKm: 1160,
      provider: "Kochi Motors",
    });
    await updateMaintenanceRecord(db.prisma, adminCtx, maint.id, {
      provider: "Kochi Service Center",
    });

    // 23. HANDOVER_CREATED
    await createManualHandover(db.prisma, adminCtx, {
      vehicleId: veh.id,
      toDriverId: driver.id,
      handoverAt: new Date(fuelAt.getTime() + 2 * 24 * 60 * 60 * 1000).toISOString(),
      odometerKm: 1160,
      condition: "GOOD",
      notes: "Clean handover",
    });

    // 24-25. ISSUE_REPORTED, ISSUE_STATUS_CHANGED
    const issue = await reportVehicleIssue(db.prisma, driverCtx, {
      vehicleId: veh.id,
      title: "Wiper worn",
      description: "Needs replacement",
    });
    await updateIssueStatus(db.prisma, adminCtx, issue.id, {
      status: "ACKNOWLEDGED",
    });

    // Verify every AU-1 action has at least one AuditLog row
    const allLogs = await db.prisma.auditLog.findMany();
    const recordedActions = new Set(allLogs.map((l) => l.action));

    for (const action of au1Actions) {
      expect(
        recordedActions.has(action),
        `Missing AuditLog row for AU-1 action "${action}"`,
      ).toBe(true);
    }

    // Verify TRIP_CLOSED includes closureType in after JSON (AU-1)
    const tripClosedLog = allLogs.find((l) => l.action === "TRIP_CLOSED");
    expect(tripClosedLog?.after).toMatchObject({ closureType: "DRIVER_LIVE" });

    // Verify no secrets in any before/after JSON
    for (const row of allLogs) {
      assertNoSecretsInJson(row.before, `AuditLog(${row.id}).before`);
      assertNoSecretsInJson(row.after, `AuditLog(${row.id}).after`);
    }

    // Verify listAuditLogs filtering & pagination
    const filtered = await listAuditLogs(db.prisma, adminCtx, {
      entityType: "Vehicle",
      entityId: veh.id,
      action: "ODOMETER_CORRECTED",
      page: 1,
      pageSize: 10,
    });
    expect(filtered.meta.total).toBe(1);
    expect(filtered.items[0]!.reason).toBe("Cluster recalibration");
  }, 45_000);

  it("AU-4: audited write rolls back if audit.record fails inside transaction", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const veh = await createVehicle(db.prisma, {
      registrationNo: "KL07AU9999",
      name: "Before Name",
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const spy = vi.spyOn(audit, "record").mockRejectedValueOnce(new Error("Simulated audit failure"));
    try {
      await expect(
        updateVehicle(db.prisma, makeCtx(admin), veh.id, { name: "After Name" }),
      ).rejects.toThrow("Simulated audit failure");
    } finally {
      spy.mockRestore();
    }

    const reloaded = await db.prisma.vehicle.findUnique({ where: { id: veh.id } });
    expect(reloaded?.name).toBe("Before Name");
  });
});
