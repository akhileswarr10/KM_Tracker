import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    fileParallelism: false,
    projects: [
      {
        test: {
          name: "core",
          include: ["packages/core/src/**/*.test.ts"],
          exclude: ["packages/core/src/**/*.stress.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "db",
          include: ["packages/db/src/**/*.test.ts", "packages/db/test/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "validators",
          include: ["packages/validators/src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "tokens",
          include: ["packages/tokens/src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        resolve: {
          alias: {
            "@": resolve(__dirname, "apps/web/src"),
          },
        },
        test: {
          name: "web",
          include: ["apps/web/src/**/*.test.ts"],
          environment: "node",
        },
      },
    ],
  },
});
