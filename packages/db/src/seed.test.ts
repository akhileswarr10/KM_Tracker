import { describe, expect, it } from "vitest";
import { assertSeedAllowed, seedDatabase } from "./seed";

describe("db:seed production guard", () => {
  it("refuses to run when NODE_ENV is production", async () => {
    expect(() => assertSeedAllowed("production")).toThrowError(/production/i);
    await expect(seedDatabase(undefined, "production")).rejects.toThrowError(/production/i);
  });

  it("allows running when NODE_ENV is development or test", () => {
    expect(() => assertSeedAllowed("development")).not.toThrow();
    expect(() => assertSeedAllowed("test")).not.toThrow();
    expect(() => assertSeedAllowed(undefined)).not.toThrow();
  });
});
