import { defineConfig } from "@playwright/test";

const port = Number(process.env["PORT"] ?? 3000);
const baseURL = process.env["PLAYWRIGHT_BASE_URL"] ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 25_000,
  },
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `pnpm --filter @vkm/web start --port ${port}`,
    url: `${baseURL}/login`,
    reuseExistingServer: !process.env["CI"],
    timeout: 120_000,
  },
});
