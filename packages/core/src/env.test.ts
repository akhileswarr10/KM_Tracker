import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { envSchema, parseEnv } from "./env";

const validBaseEnv: Record<string, string> = {
  DATABASE_URL: "postgresql://vkm:pass@localhost:5432/vkm_test",
  APP_TIMEZONE: "Asia/Kolkata",
  SESSION_SECRET: "a-very-long-session-secret-at-least-32-chars",
  CRON_SECRET: "cron-secret-16ch",
  STORAGE_DRIVER: "local",
};

describe("env validation", () => {
  it("parses valid minimal environment variables with optional S3 vars omitted", () => {
    const parsed = parseEnv(validBaseEnv);
    expect(parsed.DATABASE_URL).toBe(validBaseEnv["DATABASE_URL"]);
    expect(parsed.APP_TIMEZONE).toBe("Asia/Kolkata");
    expect(parsed.STORAGE_DRIVER).toBe("local");
    expect(parsed.DIRECT_URL).toBeUndefined();
    expect(parsed.S3_BUCKET).toBeUndefined();
  });

  it("treats empty optional strings as undefined", () => {
    const parsed = parseEnv({
      ...validBaseEnv,
      DIRECT_URL: "",
      S3_ENDPOINT: "   ",
    });
    expect(parsed.DIRECT_URL).toBeUndefined();
    expect(parsed.S3_ENDPOINT).toBeUndefined();
  });

  it("produces a readable error for missing or invalid env values", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "",
        APP_TIMEZONE: "Mars/Olympus",
        SESSION_SECRET: "short",
        CRON_SECRET: "tiny",
        STORAGE_DRIVER: "ftp",
      }),
    ).toThrowError(/Invalid environment configuration:/);

    try {
      parseEnv({
        DATABASE_URL: "",
        APP_TIMEZONE: "Mars/Olympus",
        SESSION_SECRET: "short",
        CRON_SECRET: "tiny",
        STORAGE_DRIVER: "ftp",
      });
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).toContain("DATABASE_URL");
      expect(msg).toContain("APP_TIMEZONE");
      expect(msg).toContain("SESSION_SECRET");
      expect(msg).toContain("CRON_SECRET");
      expect(msg).toContain("STORAGE_DRIVER");
    }
  });

  it("documents every envSchema key in .env.example", () => {
    const examplePath = resolve(import.meta.dirname, "../../../.env.example");
    const content = readFileSync(examplePath, "utf8");
    for (const key of Object.keys(envSchema.shape)) {
      expect(content).toContain(`${key}=`);
    }
  });
});
