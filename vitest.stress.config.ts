import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "stress",
    include: ["packages/core/src/**/*.stress.test.ts"],
    environment: "node",
  },
});
