import { expect, test } from "@playwright/test";

test.describe("Phase 9.4 PWA", () => {
  test("serves valid manifest and shows /offline page when network is off", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();

    const manifestRes = await page.request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifestJson = (await manifestRes.json()) as {
      display: string;
      start_url: string;
      theme_color: string;
      icons: Array<{ src: string }>;
    };
    expect(manifestJson.display).toBe("standalone");
    expect(manifestJson.start_url).toBe("/driver");
    expect(manifestJson.theme_color.toUpperCase()).toBe("#0F6B4B");
    expect(manifestJson.icons.length).toBeGreaterThanOrEqual(3);

    // Load a page so the service worker registers and caches /offline
    await page.goto("/login");
    await page.evaluate(async () => {
      if ("serviceWorker" in navigator) {
        await navigator.serviceWorker.ready;
      }
    });

    // Go offline and navigate to /driver -> must show /offline, never a stale trip screen
    await context.setOffline(true);
    await page.goto("/driver", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "You are offline" })).toBeVisible();
    await expect(page.getByText(/needs a live connection/i)).toBeVisible();

    await context.close();
  });
});
