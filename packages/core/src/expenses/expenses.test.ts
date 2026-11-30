import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";
import {
  createExpense,
  listExpenses,
  sumExpenseAmounts,
  updateExpense,
  voidExpense,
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

describe("expenses service (EX-1 to EX-3, AU-1)", () => {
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

  it("EX-1: sumExpenseAmounts and DB totals use exact Decimal arithmetic (0.1 + 0.2 === 0.30)", async () => {
    expect(sumExpenseAmounts(["0.1", "0.2"])).toBe("0.30");

    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    await createExpense(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
      category: "OTHER",
      amount: "0.10",
      expenseDate: "2026-02-01",
      description: "Ten paise",
    });
    await createExpense(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
      category: "OTHER",
      amount: "0.20",
      expenseDate: "2026-02-01",
      description: "Twenty paise",
    });

    const listed = await listExpenses(db.prisma, makeCtx(admin), { vehicleId: vehicle.id });
    expect(listed.totals.totalAmount).toBe("0.30");
    expect(listed.totals.count).toBe(2);
    expect(listed.totals.byCategory.OTHER).toBe("0.30");
  }, 30_000);

  it("EX-2: drivers may add FUEL and OTHER only; adding REPAIRS returns FORBIDDEN", async () => {
    const driver = await createUser(db.prisma, { role: "DRIVER" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const fuel = await createExpense(db.prisma, makeCtx(driver), {
      vehicleId: vehicle.id,
      category: "FUEL",
      amount: "1500.50",
      expenseDate: "2026-02-02",
    });
    expect(fuel.amount).toBe("1500.50");

    const other = await createExpense(db.prisma, makeCtx(driver), {
      vehicleId: vehicle.id,
      category: "OTHER",
      amount: "120.00",
      expenseDate: "2026-02-02",
    });
    expect(other.category).toBe("OTHER");

    await expect(
      createExpense(db.prisma, makeCtx(driver), {
        vehicleId: vehicle.id,
        category: "REPAIRS",
        amount: "800.00",
        expenseDate: "2026-02-02",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);
  }, 30_000);

  it("EX-3 / AU-1: voided expenses vanish from totals and all mutations are audited", async () => {
    const admin = await createUser(db.prisma, { role: "ADMIN" });
    const vehicle = await createVehicle(db.prisma, {
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const e1 = await createExpense(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
      category: "TYRES",
      amount: "4500.00",
      expenseDate: "2026-02-03",
    });
    const e2 = await createExpense(db.prisma, makeCtx(admin), {
      vehicleId: vehicle.id,
      category: "REPAIRS",
      amount: "1200.25",
      expenseDate: "2026-02-04",
    });

    const updated = await updateExpense(db.prisma, makeCtx(admin), e2.id, {
      amount: "1250.75",
    });
    expect(updated.amount).toBe("1250.75");

    await voidExpense(db.prisma, makeCtx(admin), e1.id, {
      reason: "Duplicate invoice",
    });

    const withVoided = await listExpenses(db.prisma, makeCtx(admin), {
      includeVoided: true,
    });
    expect(withVoided.items).toHaveLength(2);
    expect(withVoided.totals.count).toBe(1);
    expect(withVoided.totals.totalAmount).toBe("1250.75");
    expect(withVoided.totals.byCategory.TYRES).toBe("0.00");

    const audits = await db.prisma.auditLog.findMany({
      where: { entityType: "Expense" },
      orderBy: { createdAt: "asc" },
    });
    expect(audits.map((a) => a.action)).toEqual([
      "EXPENSE_CREATED",
      "EXPENSE_CREATED",
      "EXPENSE_UPDATED",
      "EXPENSE_VOIDED",
    ]);
  }, 30_000);
});
