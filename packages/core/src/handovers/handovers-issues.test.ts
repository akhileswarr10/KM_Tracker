import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";
import { listVehicleIssues, reportVehicleIssue, updateIssueStatus } from "../issues";
import { createManualHandover, listHandoverRecords } from "./service";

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

describe("handovers and vehicle issues (HO-1, HO-2, AU-1)", () => {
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

  it("HO-1 / OD-2: admin creates manual handover with HO-2 condition and updates odometer", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driverA = await createUser(db.prisma, { role: "DRIVER" });
    const driverB = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 5000,
      currentOdometer: 5000,
    });

    const handover = await createManualHandover(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
      fromDriverId: driverA.id,
      toDriverId: driverB.id,
      odometerKm: 5150,
      condition: "MINOR_ISSUES",
      fuelLevel: "HALF",
      notes: "Small scratch on rear bumper",
    });

    expect(handover.condition).toBe("MINOR_ISSUES");
    expect(handover.odometerKm).toBe(5150);

    const listed = await listHandoverRecords(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
    });
    expect(listed.items).toHaveLength(1);

    const updatedVehicle = await db.prisma.vehicle.findUniqueOrThrow({
      where: { id: vehicle.id },
    });
    expect(updatedVehicle.currentOdometer).toBe(5150);
  }, 30_000);

  it("HO-2 / AU-1: driver cannot see another driver's issue; status changes are admin-only and audited", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const driverA = await createUser(db.prisma, { role: "DRIVER" });
    const driverB = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 5000,
      currentOdometer: 5000,
    });

    const issue = await reportVehicleIssue(db.prisma, makeCtx(driverA), {
      vehicleId: vehicle.id,
      title: "Headlight flickering",
      description: "Left low beam flickers on bumps",
    });
    expect(issue.status).toBe("OPEN");

    const driverAList = await listVehicleIssues(db.prisma, makeCtx(driverA));
    expect(driverAList.items).toHaveLength(1);

    const driverBList = await listVehicleIssues(db.prisma, makeCtx(driverB));
    expect(driverBList.items).toHaveLength(0);

    await expect(
      updateIssueStatus(db.prisma, makeCtx(driverA), issue.id, { status: "RESOLVED" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    const ack = await updateIssueStatus(db.prisma, makeCtx(admin), issue.id, {
      status: "ACKNOWLEDGED",
    });
    expect(ack.status).toBe("ACKNOWLEDGED");

    const resolved = await updateIssueStatus(db.prisma, makeCtx(admin), issue.id, {
      status: "RESOLVED",
    });
    expect(resolved.status).toBe("RESOLVED");
    expect(resolved.resolvedById).toBe(admin.id);

    const audits = await db.prisma.auditLog.findMany({
      where: { entityType: "VehicleIssue", entityId: issue.id },
      orderBy: { createdAt: "asc" },
    });
    expect(audits.map((a) => a.action)).toEqual([
      "ISSUE_REPORTED",
      "ISSUE_STATUS_CHANGED",
      "ISSUE_STATUS_CHANGED",
    ]);
  }, 30_000);
});
