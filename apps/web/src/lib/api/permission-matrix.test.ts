import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "@vkm/core";
import { createUser, createVehicle, setupTestDb, type TestDbContext } from "@vkm/db/test";
import {
  createCronAlertsHandler,
  createListNotificationsHandler,
  createMarkNotificationReadHandler,
} from "@/lib/api/alert-handlers";
import {
  createAttachmentUrlHandler,
  createConfirmAttachmentHandler,
  createRequestUploadUrlHandler,
} from "@/lib/api/attachment-handlers";
import { createListAuditLogsHandler } from "@/lib/api/audit-handlers";
import {
  createChangePasswordHandler,
  createLoginHandler,
  createLogoutHandler,
  createMeHandler,
} from "@/lib/api/auth-handlers";
import {
  createGetAdminDashboardHandler,
  createGetDriverDashboardHandler,
} from "@/lib/api/dashboard-handlers";
import {
  createCreateExpenseHandler,
  createListExpensesHandler,
  createUpdateExpenseHandler,
  createVoidExpenseHandler,
} from "@/lib/api/expense-handlers";
import { createExportTripsCsvHandler } from "@/lib/api/export-handlers";
import {
  createCreateFuelHandler,
  createListFuelHandler,
  createUpdateFuelHandler,
  createVoidFuelHandler,
} from "@/lib/api/fuel-handlers";
import {
  createCreateHandoverHandler,
  createListHandoversHandler,
  createListIssuesHandler,
  createReportIssueHandler,
  createUpdateIssueStatusHandler,
} from "@/lib/api/handover-issue-handlers";
import {
  createCreateMaintenanceHandler,
  createListMaintenanceHandler,
  createUpdateMaintenanceHandler,
} from "@/lib/api/maintenance-handlers";
import {
  createDailyReportHandler,
  createDriverReportHandler,
  createExpenseReportHandler,
  createVehicleReportHandler,
} from "@/lib/api/report-handlers";
import {
  createActiveTripHandler,
  createAdminCloseTripHandler,
  createCorrectTripHandler,
  createEndTripHandler,
  createEndTripUnknownHandler,
  createGetTripHandler,
  createListTripsHandler,
  createResolveReviewHandler,
  createReviewQueueHandler,
  createStartTripHandler,
  createVoidTripHandler,
} from "@/lib/api/trip-handlers";
import {
  createCreateUserHandler,
  createDeactivateUserHandler,
  createListUsersHandler,
  createResetUserPasswordHandler,
  createUpdateUserHandler,
} from "@/lib/api/user-handlers";
import {
  createAvailableVehiclesHandler,
  createCreateVehicleHandler,
  createDeactivateVehicleHandler,
  createGetVehicleHandler,
  createListVehiclesHandler,
  createUpdateVehicleHandler,
  createVehicleMileageHandler,
  createVehicleOdometerCorrectionHandler,
  createVehicleOdometerTimelineHandler,
} from "@/lib/api/vehicle-handlers";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";
const TEST_CRON_SECRET = "test-cron-secret-must-be-at-least-16-chars";

interface ContractRoute {
  method: string;
  path: string;
  role: "public" | "A" | "D" | "*" | "secret";
}

function parseApiContract(): ContractRoute[] {
  const contractPath = resolve(__dirname, "../../../../../docs/API_CONTRACT.md");
  const raw = readFileSync(contractPath, "utf8");
  const routes: ContractRoute[] = [];

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cols = trimmed
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cols.length < 3) continue;
    const [methodsCol, pathCol, roleCol] = cols;
    if (!methodsCol || !pathCol || !roleCol) continue;
    if (methodsCol === "Method" || methodsCol.startsWith("---")) continue;

    for (const method of methodsCol.split(",").map((m) => m.trim().toUpperCase())) {
      routes.push({
        method,
        path: pathCol,
        role: roleCol as ContractRoute["role"],
      });
    }
  }
  return routes;
}

async function loginBearer(
  db: TestDbContext,
  loginId: string,
  password: string,
): Promise<string> {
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

describe("API_CONTRACT.md permission matrix", () => {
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

  it("enforces role permissions across every single route in docs/API_CONTRACT.md", async () => {
    const contractRoutes = parseApiContract();
    expect(contractRoutes.length).toBeGreaterThanOrEqual(45);

    const pwHash = await hashPassword("Pass@1234");
    const admin = await createUser(db.prisma, {
      loginId: "matrix_admin",
      role: "ADMIN",
      passwordHash: pwHash,
    });
    const driver = await createUser(db.prisma, {
      loginId: "matrix_driver",
      role: "DRIVER",
      passwordHash: pwHash,
    });
    const vehicle = await createVehicle(db.prisma, {
      registrationNo: "KL07MX1001",
      initialOdometer: 1000,
      currentOdometer: 1000,
    });

    const adminToken = await loginBearer(db, "matrix_admin", "Pass@1234");
    const driverToken = await loginBearer(db, "matrix_driver", "Pass@1234");

    const dummyId = "00000000-0000-4000-8000-000000000001";

    type HandlerFn = (
      req: NextRequest,
      ctx?: { params: Promise<Record<string, string>> },
    ) => Promise<Response>;

    const routeMap = new Map<string, HandlerFn>([
      ["POST /auth/login", createLoginHandler(db.prisma, TEST_SECRET)],
      ["POST /auth/logout", createLogoutHandler(db.prisma)],
      ["POST /auth/change-password", createChangePasswordHandler(db.prisma)],
      ["GET /me", createMeHandler(db.prisma)],

      ["GET /users", createListUsersHandler(db.prisma)],
      ["POST /users", createCreateUserHandler(db.prisma)],
      ["PATCH /users/:id", createUpdateUserHandler(db.prisma)],
      ["POST /users/:id/reset-password", createResetUserPasswordHandler(db.prisma)],
      ["POST /users/:id/deactivate", createDeactivateUserHandler(db.prisma)],

      ["GET /vehicles", createListVehiclesHandler(db.prisma)],
      ["GET /vehicles/available", createAvailableVehiclesHandler(db.prisma)],
      ["POST /vehicles", createCreateVehicleHandler(db.prisma)],
      ["GET /vehicles/:id", createGetVehicleHandler(db.prisma)],
      ["PATCH /vehicles/:id", createUpdateVehicleHandler(db.prisma)],
      ["POST /vehicles/:id/deactivate", createDeactivateVehicleHandler(db.prisma)],
      ["GET /vehicles/:id/mileage", createVehicleMileageHandler(db.prisma)],
      ["GET /vehicles/:id/odometer-timeline", createVehicleOdometerTimelineHandler(db.prisma)],
      ["POST /vehicles/:id/odometer-correction", createVehicleOdometerCorrectionHandler(db.prisma)],

      ["GET /trips", createListTripsHandler(db.prisma)],
      ["GET /trips/active", createActiveTripHandler(db.prisma)],
      ["GET /trips/:id", createGetTripHandler(db.prisma)],
      ["POST /trips", createStartTripHandler(db.prisma)],
      ["POST /trips/:id/end", createEndTripHandler(db.prisma)],
      ["POST /trips/:id/end-unknown", createEndTripUnknownHandler(db.prisma)],
      ["POST /trips/:id/admin-close", createAdminCloseTripHandler(db.prisma)],
      ["POST /trips/:id/resolve-review", createResolveReviewHandler(db.prisma)],
      ["POST /trips/:id/correct", createCorrectTripHandler(db.prisma)],
      ["POST /trips/:id/void", createVoidTripHandler(db.prisma)],
      ["GET /trips/review-queue", createReviewQueueHandler(db.prisma)],

      ["GET /fuel", createListFuelHandler(db.prisma)],
      ["POST /fuel", createCreateFuelHandler(db.prisma)],
      ["PATCH /fuel/:id", createUpdateFuelHandler(db.prisma)],
      ["POST /fuel/:id/void", createVoidFuelHandler(db.prisma)],

      ["GET /expenses", createListExpensesHandler(db.prisma)],
      ["POST /expenses", createCreateExpenseHandler(db.prisma)],
      ["PATCH /expenses/:id", createUpdateExpenseHandler(db.prisma)],
      ["POST /expenses/:id/void", createVoidExpenseHandler(db.prisma)],

      ["GET /maintenance", createListMaintenanceHandler(db.prisma)],
      ["POST /maintenance", createCreateMaintenanceHandler(db.prisma)],
      ["PATCH /maintenance/:id", createUpdateMaintenanceHandler(db.prisma)],

      ["GET /handovers", createListHandoversHandler(db.prisma)],
      ["POST /handovers", createCreateHandoverHandler(db.prisma)],

      ["GET /issues", createListIssuesHandler(db.prisma)],
      ["POST /issues", createReportIssueHandler(db.prisma)],
      ["PATCH /issues/:id", createUpdateIssueStatusHandler(db.prisma)],

      ["POST /attachments/upload-url", createRequestUploadUrlHandler(db.prisma)],
      ["POST /attachments/:id/confirm", createConfirmAttachmentHandler(db.prisma)],
      ["GET /attachments/:id/url", createAttachmentUrlHandler(db.prisma)],

      ["GET /reports/vehicles", createVehicleReportHandler(db.prisma)],
      ["GET /reports/drivers", createDriverReportHandler(db.prisma)],
      ["GET /reports/daily", createDailyReportHandler(db.prisma)],
      ["GET /reports/expenses", createExpenseReportHandler(db.prisma)],
      ["GET /exports/trips.csv", createExportTripsCsvHandler(db.prisma)],

      ["GET /dashboard/admin", createGetAdminDashboardHandler(db.prisma, TEST_SECRET)],
      ["GET /dashboard/driver", createGetDriverDashboardHandler(db.prisma, TEST_SECRET)],
      ["GET /notifications", createListNotificationsHandler(db.prisma, TEST_SECRET)],
      ["POST /notifications/:id/read", createMarkNotificationReadHandler(db.prisma, TEST_SECRET)],
      ["GET /audit", createListAuditLogsHandler(db.prisma, TEST_SECRET)],
      ["GET /internal/cron/alerts", createCronAlertsHandler(db.prisma, TEST_CRON_SECRET)],
    ]);

    for (const route of contractRoutes) {
      const key = `${route.method} ${route.path}`;
      const handler = routeMap.get(key);
      expect(handler, `Missing handler in permission matrix for "${key}"`).toBeDefined();
      if (!handler) continue;

      const resolvedPath = route.path.replace(":id", vehicle.id || dummyId);
      const makeReq = (token?: string) =>
        new NextRequest(`http://localhost:3000/api/v1${resolvedPath}`, {
          method: route.method,
          headers: {
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(route.method !== "GET" ? { "content-type": "application/json" } : {}),
          },
          ...(route.method !== "GET" ? { body: "{}" } : {}),
        });
      const routeCtx = route.path.includes(":id")
        ? { params: Promise.resolve({ id: dummyId }) }
        : undefined;

      // Skip POST /auth/logout with shared tokens; test logout with dedicated tokens at the end
      if (key === "POST /auth/logout") {
        const unauth = await handler(makeReq(), routeCtx);
        expect(unauth.status, `${key} (no session)`).toBe(401);
        const tempDriver = await loginBearer(db, "matrix_driver", "Pass@1234");
        const tempAdmin = await loginBearer(db, "matrix_admin", "Pass@1234");
        const drvOut = await handler(makeReq(tempDriver), routeCtx);
        expect(drvOut.status, `${key} (driver)`).toBe(200);
        const admOut = await handler(makeReq(tempAdmin), routeCtx);
        expect(admOut.status, `${key} (admin)`).toBe(200);
        continue;
      }

      // 1. No session
      const noSessionRes = await handler(makeReq(), routeCtx);
      if (route.role === "public") {
        expect([200, 400, 422]).toContain(noSessionRes.status);
      } else {
        expect(noSessionRes.status, `${key} (no session)`).toBe(401);
      }

      // 2. Driver session
      const driverRes = await handler(makeReq(driverToken), routeCtx);
      if (route.role === "A") {
        expect(driverRes.status, `${key} (driver)`).toBe(403);
      } else if (route.role === "secret") {
        expect(driverRes.status, `${key} (driver)`).toBe(401);
      } else {
        expect(
          driverRes.status === 401 || driverRes.status === 403,
          `${key} (driver got ${driverRes.status})`,
        ).toBe(false);
      }

      // 3. Admin session
      const adminRes = await handler(makeReq(adminToken), routeCtx);
      if (route.role === "D") {
        // BUSINESS_RULES.md Permissions allows admins to start/close trips, while /dashboard/driver is driver-only
        if (route.path === "/dashboard/driver") {
          expect(adminRes.status, `${key} (admin)`).toBe(403);
        } else {
          expect(adminRes.status, `${key} (admin)`).not.toBe(401);
        }
      } else if (route.role === "secret") {
        expect(adminRes.status, `${key} (admin)`).toBe(401);
      } else {
        expect(
          adminRes.status === 401 || adminRes.status === 403,
          `${key} (admin got ${adminRes.status})`,
        ).toBe(false);
      }
    }

    // Verify no passwordHash or tokenHash leaked on /me or /users
    const meRes = await createMeHandler(db.prisma)(
      new NextRequest("http://localhost:3000/api/v1/me", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    const meText = await meRes.text();
    expect(meText).not.toContain("passwordHash");
    expect(meText).not.toContain("tokenHash");

    const usersRes = await createListUsersHandler(db.prisma)(
      new NextRequest("http://localhost:3000/api/v1/users", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    const usersText = await usersRes.text();
    expect(usersText).not.toContain("passwordHash");
    expect(usersText).not.toContain("tokenHash");
    expect(admin.id).toBeDefined();
    expect(driver.id).toBeDefined();
  }, 60_000);
});
