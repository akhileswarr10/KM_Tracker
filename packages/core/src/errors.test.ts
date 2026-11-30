import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AppError, ERROR_HTTP_STATUS, isAppError, type ErrorCode } from "./errors";

function parseErrorCodesFromApiContract(): Map<string, number> {
  const docPath = resolve(import.meta.dirname, "../../../docs/API_CONTRACT.md");
  const markdown = readFileSync(docPath, "utf8");
  const sectionMatch = markdown.match(/## Error codes\s+([\s\S]*?)\r?\n\r?\n/);
  if (!sectionMatch?.[1]) {
    throw new Error("Could not find ## Error codes section in docs/API_CONTRACT.md");
  }

  const map = new Map<string, number>();
  const matches = sectionMatch[1].matchAll(/([A-Z_]+)\s+(\d{3})/g);
  for (const match of matches) {
    const code = match[1];
    const status = Number(match[2]);
    if (code) {
      map.set(code, status);
    }
  }
  return map;
}

describe("AppError and error codes", () => {
  it("matches every error code and HTTP status in docs/API_CONTRACT.md", () => {
    const docCodes = parseErrorCodesFromApiContract();
    const definedCodes = Object.keys(ERROR_HTTP_STATUS);

    expect(definedCodes.sort()).toEqual([...docCodes.keys()].sort());
    for (const [code, status] of docCodes.entries()) {
      expect(ERROR_HTTP_STATUS[code as ErrorCode]).toBe(status);
    }
  });

  it("constructs an AppError with matching HTTP status and JSON envelope", () => {
    const err = new AppError("VEHICLE_BUSY", "Vehicle already has an active trip", {
      vehicleId: "v-1",
    });

    expect(isAppError(err)).toBe(true);
    expect(isAppError(new Error("plain"))).toBe(false);
    expect(err.code).toBe("VEHICLE_BUSY");
    expect(err.status).toBe(409);
    expect(err.toJSON()).toEqual({
      error: {
        code: "VEHICLE_BUSY",
        message: "Vehicle already has an active trip",
        details: { vehicleId: "v-1" },
      },
    });
  });
});
