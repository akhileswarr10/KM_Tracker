import { expect, test, type Page } from "@playwright/test";
import { Prisma } from "@vkm/db";
import { resetAndSeedE2eBase, withE2eDb } from "./db-helper";

const MOBILE_VIEWPORT = { width: 390, height: 844 };
const DESKTOP_VIEWPORT = { width: 1280, height: 800 };

async function signIn(page: Page, loginId: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Login ID").fill(loginId);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 25_000 });
}

test.describe("Phase 9.2 E2E scenarios", () => {
  test("1. Driver signs in (forced password change), starts a trip, ends it, and sees distance", async ({
    browser,
  }) => {
    await withE2eDb(resetAndSeedE2eBase);

    const ctx = await browser.newContext({ viewport: MOBILE_VIEWPORT });
    const page = await ctx.newPage();

    await signIn(page, "e2e_driver1", "TempPass123");
    await expect(page).toHaveURL(/\/change-password/);

    await page.getByRole("textbox", { name: "Current password", exact: true }).fill("TempPass123");
    await page.getByRole("textbox", { name: "New password", exact: true }).fill("NewPass123");
    await page.getByRole("textbox", { name: "Confirm new password", exact: true }).fill("NewPass123");
    await page.getByRole("button", { name: "Update password" }).click();

    await expect(page).toHaveURL(/\/driver\/trips|\/driver$/);
    if (!page.url().includes("/driver/trips")) {
      await page.getByRole("link", { name: "Start trip" }).first().click();
    }
    await expect(page).toHaveURL(/\/driver\/trips/);

    await page.getByRole("button", { name: /KL07E2E101/ }).click();
    await page.getByLabel("Enter the reading on the odometer (km)").fill("10000");
    await page.getByRole("button", { name: "Start trip" }).click();

    await expect(page.getByText("On trip")).toBeVisible();
    await page.getByRole("button", { name: "End trip" }).click();
    await page.getByLabel("Enter the reading on the odometer (km)").fill("10150");
    await page.getByRole("button", { name: "End trip" }).click();

    await expect(page.getByText("150 km")).toBeVisible();
    await ctx.close();
  });

  test("2. Two drivers race for one vehicle; one is told it is busy", async ({
    browser,
  }) => {
    await withE2eDb(async (prisma) => {
      await resetAndSeedE2eBase(prisma);
      await prisma.user.update({
        where: { loginId: "e2e_driver1" },
        data: { mustChangePassword: false },
      });
    });

    const ctx1 = await browser.newContext({ viewport: MOBILE_VIEWPORT });
    const ctx2 = await browser.newContext({ viewport: MOBILE_VIEWPORT });
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await signIn(page1, "e2e_driver1", "TempPass123");
    await page1.goto("/driver/trips");
    await page1.getByRole("button", { name: /KL07E2E102/ }).click();

    await signIn(page2, "e2e_driver2", "DriverPass123");
    await page2.goto("/driver/trips");
    await page2.getByRole("button", { name: /KL07E2E102/ }).click();

    // Driver 1 wins
    await page1.getByLabel("Enter the reading on the odometer (km)").fill("20000");
    await page1.getByRole("button", { name: "Start trip" }).click();
    await expect(page1.getByText("On trip")).toBeVisible();

    // Driver 2 submits without refreshing -> receives busy/open-trip error
    await page2.getByLabel("Enter the reading on the odometer (km)").fill("20000");
    await page2.getByRole("button", { name: "Start trip" }).click();
    await expect(
      page2.getByText(/This vehicle already has an active trip|open trip|busy/i),
    ).toBeVisible();

    await ctx1.close();
    await ctx2.close();
  });

  test("3. Driver forgets to close trip; next driver closes it; admin confirms in review queue", async ({
    browser,
  }) => {
    await withE2eDb(async (prisma) => {
      const { driver1, vehicle1 } = await resetAndSeedE2eBase(prisma);
      await prisma.trip.create({
        data: {
          vehicleId: vehicle1.id,
          driverId: driver1.id,
          startKm: 10000,
          startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
          status: "ACTIVE",
        },
      });
    });

    // Driver 2 on mobile picks KL07E2E101, sees open trip, closes it at 10250
    const driverCtx = await browser.newContext({ viewport: MOBILE_VIEWPORT });
    const driverPage = await driverCtx.newPage();
    await signIn(driverPage, "e2e_driver2", "DriverPass123");
    await driverPage.goto("/driver/trips");
    await driverPage.getByRole("button", { name: /KL07E2E101/ }).click();
    await expect(driverPage.getByText("Previous trip still open")).toBeVisible();
    await driverPage.getByLabel("Enter the reading on the odometer (km)").fill("10250");
    await driverPage.getByRole("button", { name: "Start trip" }).click();
    await expect(driverPage.getByText("On trip")).toBeVisible();
    await driverCtx.close();

    // Admin on desktop sees it in review queue and confirms it
    const adminCtx = await browser.newContext({ viewport: DESKTOP_VIEWPORT });
    const adminPage = await adminCtx.newPage();
    await signIn(adminPage, "e2e_admin", "AdminPass123");
    await adminPage.goto("/admin/trips");
    await adminPage.getByRole("tab", { name: /Review queue/i }).click();
    await adminPage.getByRole("row", { name: /KL07E2E101/ }).click();
    await adminPage.getByLabel("Review note").fill("Confirmed via next-driver handover");
    await adminPage.getByRole("button", { name: "Confirm reading" }).click();
    await expect(adminPage.getByText("No trips waiting for review.")).toBeVisible();
    await adminCtx.close();
  });

  test("4. Driver chooses 'I don't remember'; vehicle is free at once; admin resolves within bound", async ({
    browser,
  }) => {
    await withE2eDb(async (prisma) => {
      const { driver1, vehicle1 } = await resetAndSeedE2eBase(prisma);
      await prisma.user.update({
        where: { id: driver1.id },
        data: { mustChangePassword: false },
      });
      await prisma.trip.create({
        data: {
          vehicleId: vehicle1.id,
          driverId: driver1.id,
          startKm: 10000,
          startedAt: new Date(Date.now() - 20 * 60 * 60 * 1000), // stale > 16h
          status: "ACTIVE",
        },
      });
    });

    // Driver 1 chooses "I don't remember"
    const ctx1 = await browser.newContext({ viewport: MOBILE_VIEWPORT });
    const page1 = await ctx1.newPage();
    await signIn(page1, "e2e_driver1", "TempPass123");
    await page1.goto("/driver/trips");
    await expect(page1.getByText("Trip still open")).toBeVisible();
    await page1.getByRole("button", { name: "I don't remember" }).click();
    await expect(page1.getByText("Trip closed. Sent for review.")).toBeVisible();
    await page1.getByRole("button", { name: "Done" }).click();
    // Picker loads immediately -> vehicle is free at once
    await expect(page1.getByRole("button", { name: /KL07E2E101/ })).toBeVisible();
    await ctx1.close();

    // Driver 2 starts a new trip at 10200, setting endKmUpperBound = 10200 on Driver 1's trip
    const ctx2 = await browser.newContext({ viewport: MOBILE_VIEWPORT });
    const page2 = await ctx2.newPage();
    await signIn(page2, "e2e_driver2", "DriverPass123");
    await page2.goto("/driver/trips");
    await page2.getByRole("button", { name: /KL07E2E101/ }).click();
    await page2.getByLabel("Enter the reading on the odometer (km)").fill("10200");
    await page2.getByRole("button", { name: "Start trip" }).click();
    await expect(page2.getByText("On trip")).toBeVisible();
    await ctx2.close();

    // Admin resolves Driver 1's trip within [10000, 10200]
    const adminCtx = await browser.newContext({ viewport: DESKTOP_VIEWPORT });
    const adminPage = await adminCtx.newPage();
    await signIn(adminPage, "e2e_admin", "AdminPass123");
    await adminPage.goto("/admin/trips");
    await adminPage.getByRole("tab", { name: /Review queue/i }).click();
    await adminPage.getByRole("row", { name: /KL07E2E101/ }).click();
    await adminPage.getByLabel("Confirmed end reading (km)").fill("10180");
    await adminPage.getByLabel("Review note").fill("Verified against toll log");
    await adminPage.getByRole("button", { name: "Confirm reading" }).click();
    await expect(adminPage.getByText("No trips waiting for review.")).toBeVisible();
    await adminCtx.close();
  });

  test("5. Reserve-to-reserve fuel entry shows Approximate tag on vehicle mileage", async ({
    browser,
  }) => {
    let vehicle1Id = "";
    await withE2eDb(async (prisma) => {
      const { vehicle1 } = await resetAndSeedE2eBase(prisma);
      vehicle1Id = vehicle1.id;
    });

    // Driver 2 logs two reserve fills without kmOnReserve on mobile
    const driverCtx = await browser.newContext({ viewport: MOBILE_VIEWPORT });
    const driverPage = await driverCtx.newPage();
    await signIn(driverPage, "e2e_driver2", "DriverPass123");
    await driverPage.goto("/driver/fuel");

    // Select KL07E2E101 (RESERVE_TO_RESERVE)
    await driverPage.getByRole("combobox", { name: "Vehicle", exact: true }).click();
    await driverPage.getByRole("option", { name: /KL07E2E101/ }).click();

    // Fill 1: 10,000 km, 25 L, 100 INR/L, atReserve=true
    await driverPage.getByLabel("Odometer reading at pump (km)").fill("10000");
    await driverPage.getByLabel("Litres").fill("25");
    await driverPage.getByLabel("Price / litre (INR)").fill("100");
    await driverPage.getByText("Filled when the reserve light came on").click();
    await driverPage.getByRole("button", { name: "Log fuel fill-up" }).click();
    await expect(driverPage.getByText(/Fuel logged:/)).toBeVisible();

    // Fill 2: 10,300 km, 20 L, 100 INR/L, atReserve=true -> 300 / 25 = 12 km/L (approximate)
    await driverPage.getByRole("combobox", { name: "Vehicle", exact: true }).click();
    await driverPage.getByRole("option", { name: /KL07E2E101/ }).click();
    await driverPage.getByLabel("Odometer reading at pump (km)").fill("10300");
    await driverPage.getByLabel("Litres").fill("20");
    await driverPage.getByLabel("Price / litre (INR)").fill("100");
    await driverPage.getByText("Filled when the reserve light came on").click();
    await driverPage.getByRole("button", { name: "Log fuel fill-up" }).click();
    await expect(driverPage.getByText(/Fuel logged:.*10,300 km/)).toBeVisible();
    await driverCtx.close();

    // Admin checks vehicle detail on desktop and sees "Approximate"
    const adminCtx = await browser.newContext({ viewport: DESKTOP_VIEWPORT });
    const adminPage = await adminCtx.newPage();
    await signIn(adminPage, "e2e_admin", "AdminPass123");
    await adminPage.goto(`/admin/vehicles/${vehicle1Id}`);
    await expect(adminPage.getByText("Approximate").first()).toBeVisible();
    await adminCtx.close();
  });

  test("6. Admin report totals match fixtures (verified, unverified, unresolved, voided excluded)", async ({
    browser,
  }) => {
    await withE2eDb(async (prisma) => {
      const { admin, driver2, vehicle1 } = await resetAndSeedE2eBase(prisma);
      const now = new Date();

      // Verified trip: 120 km
      await prisma.trip.create({
        data: {
          vehicleId: vehicle1.id,
          driverId: driver2.id,
          startKm: 10000,
          endKm: 10120,
          distanceKm: 120,
          startedAt: new Date(now.getTime() - 4 * 60 * 60 * 1000),
          endedAt: new Date(now.getTime() - 3 * 60 * 60 * 1000),
          status: "CLOSED",
          closureType: "DRIVER_LIVE",
          isVerified: true,
        },
      });

      // Unverified trip: 80 km
      await prisma.trip.create({
        data: {
          vehicleId: vehicle1.id,
          driverId: driver2.id,
          startKm: 10120,
          endKm: 10200,
          distanceKm: 80,
          startedAt: new Date(now.getTime() - 3 * 60 * 60 * 1000),
          endedAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
          status: "CLOSED",
          closureType: "DRIVER_LATE",
          isVerified: false,
          reviewStatus: "PENDING",
        },
      });

      // Unresolved trip: endKm null, upper bound 10250 -> up to 50 km
      await prisma.trip.create({
        data: {
          vehicleId: vehicle1.id,
          driverId: driver2.id,
          startKm: 10200,
          endKm: null,
          distanceKm: null,
          endKmUpperBound: 10250,
          startedAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
          endedAt: new Date(now.getTime() - 60 * 60 * 1000),
          status: "CLOSED",
          closureType: "DRIVER_UNKNOWN",
          isVerified: false,
          reviewStatus: "PENDING",
        },
      });

      // Voided trip: 999 km (must be excluded)
      await prisma.trip.create({
        data: {
          vehicleId: vehicle1.id,
          driverId: driver2.id,
          startKm: 10250,
          endKm: 11249,
          distanceKm: 999,
          startedAt: new Date(now.getTime() - 60 * 60 * 1000),
          endedAt: now,
          status: "CLOSED",
          isVerified: true,
          voidedAt: now,
          voidedById: admin.id,
          voidReason: "Fixture voided",
        },
      });

      await prisma.expense.create({
        data: {
          vehicleId: vehicle1.id,
          category: "OTHER",
          amount: new Prisma.Decimal("500.00"),
          expenseDate: now,
          addedById: admin.id,
        },
      });
    });

    const adminCtx = await browser.newContext({ viewport: DESKTOP_VIEWPORT });
    const adminPage = await adminCtx.newPage();
    await signIn(adminPage, "e2e_admin", "AdminPass123");
    await adminPage.goto("/admin/reports");

    const row = adminPage.getByRole("row", { name: /KL07E2E101/ });
    await expect(row).toBeVisible();
    await expect(row).toContainText("120");
    await expect(row).toContainText("80");
    await expect(row).toContainText("1 (up to 50 km)");
    await expect(row).not.toContainText("999");

    await adminCtx.close();
  });
});
