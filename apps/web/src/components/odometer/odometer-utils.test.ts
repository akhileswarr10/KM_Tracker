import { describe, expect, it } from "vitest";
import {
  formatOdometerCells,
  parseOdometerDigits,
  sanitizeOdometerInput,
  validateOdometerRange,
} from "./odometer-utils";

describe("OdometerInput formatting and validation", () => {
  it("sanitizes pasted strings, strips units/commas/spaces, and handles leading zeros", () => {
    expect(sanitizeOdometerInput("25,150 km")).toBe("25150");
    expect(sanitizeOdometerInput("  001234 ")).toBe("1234");
    expect(sanitizeOdometerInput("0")).toBe("0");
    expect(sanitizeOdometerInput("abc")).toBe("");
    expect(sanitizeOdometerInput("123456789")).toBe("1234567");
    expect(parseOdometerDigits("25150")).toBe(25150);
    expect(parseOdometerDigits("")).toBeNull();
  });

  it("formats digits into condensed cells with thousands grouping", () => {
    expect(formatOdometerCells("")).toEqual([]);
    expect(formatOdometerCells("950").map((t) => t.char).join("")).toBe("950");
    expect(formatOdometerCells("25150").map((t) => t.char).join("")).toBe("25,150");
    expect(formatOdometerCells("1234567").map((t) => t.char).join("")).toBe("1,234,567");
  });

  it("validates against minKm and maxKm with plain diagnostic messages", () => {
    expect(validateOdometerRange(null, 25150)).toMatchObject({
      valid: false,
      status: "empty",
    });

    const tooLow = validateOdometerRange(25100, 25150);
    expect(tooLow.valid).toBe(false);
    expect(tooLow.status).toBe("too_low");
    expect(tooLow.message).toContain("25,150 km");
    expect(tooLow.message).not.toContain("!");

    const outOfRange = validateOdometerRange(26000, 25150, 25500);
    expect(outOfRange.valid).toBe(false);
    expect(outOfRange.status).toBe("out_of_range");

    expect(validateOdometerRange(25150, 25150)).toEqual({
      valid: true,
      status: "ok",
      message: null,
    });
  });
});
