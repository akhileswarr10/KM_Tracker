import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { colors, focusRing, radius, tokens, typeScale } from "./tokens";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((val) => {
    const s = val / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hex1: string, hex2: string): number {
  const l1 = relativeLuminance(hexToRgb(hex1));
  const l2 = relativeLuminance(hexToRgb(hex2));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("tokens", () => {
  it("matches tokens.json exports exactly", () => {
    const jsonPath = resolve(import.meta.dirname, "../tokens.json");
    const jsonContent = JSON.parse(readFileSync(jsonPath, "utf8"));
    expect(tokens.colors).toEqual(jsonContent.colors);
    expect(tokens.radius).toEqual(jsonContent.radius);
    expect(tokens.typeScale).toEqual(jsonContent.typeScale);
    expect(tokens.fonts).toEqual(jsonContent.fonts);
    expect(tokens.spacing).toEqual(jsonContent.spacing);
    expect(tokens.focusRing).toEqual(jsonContent.focusRing);
  });

  it("exports the required highway milestone colors from DESIGN_BRIEF section 2", () => {
    expect(colors.chalk).toBe("#EEF1F0");
    expect(colors.sheet).toBe("#FBFCFB");
    expect(colors.ink).toBe("#16252A");
    expect(colors.slate).toBe("#5A6A70");
    expect(colors.signboard).toBe("#0F6B4B");
    expect(colors.milestone).toBe("#E3B01C");
    expect(colors.brake).toBe("#B3261E");
    expect(colors.rule).toBe("rgba(22, 37, 42, 0.14)");
  });

  it("exports role-based radii from DESIGN_BRIEF section 4", () => {
    expect(radius.input).toBe("3px");
    expect(radius.button).toBe("3px");
    expect(radius.panel).toBe("6px");
    expect(radius.dialog).toBe("10px");
    expect(radius.sheet).toBe("10px");
    expect(radius.dot).toBe("9999px");
  });

  it("exports the focus ring specifications", () => {
    expect(focusRing.width).toBe("2px");
    expect(focusRing.offset).toBe("2px");
    expect(focusRing.color).toBe("#0F6B4B");
  });

  it("exports type scale steps from DESIGN_BRIEF section 3", () => {
    expect(typeScale[13].fontSize).toBe("13px");
    expect(typeScale[14].fontSize).toBe("14px");
    expect(typeScale[15].fontSize).toBe("15px");
    expect(typeScale[16].fontSize).toBe("16px");
    expect(typeScale[19].fontSize).toBe("19px");
    expect(typeScale[23].fontSize).toBe("23px");
    expect(typeScale[28].fontSize).toBe("28px");
    expect(typeScale[34].fontSize).toBe("34px");
  });

  it("meets WCAG AA contrast for text color pairings", () => {
    // Normal text requires at least 4.5:1
    const inkOnChalk = contrastRatio(colors.ink, colors.chalk);
    const inkOnSheet = contrastRatio(colors.ink, colors.sheet);
    const slateOnChalk = contrastRatio(colors.slate, colors.chalk);
    const slateOnSheet = contrastRatio(colors.slate, colors.sheet);
    const sheetOnSignboard = contrastRatio(colors.sheet, colors.signboard);
    const inkOnMilestone = contrastRatio(colors.ink, colors.milestone);
    const sheetOnBrake = contrastRatio(colors.sheet, colors.brake);

    expect(inkOnChalk).toBeGreaterThanOrEqual(4.5);
    expect(inkOnSheet).toBeGreaterThanOrEqual(4.5);
    expect(slateOnChalk).toBeGreaterThanOrEqual(4.5);
    expect(slateOnSheet).toBeGreaterThanOrEqual(4.5);
    expect(sheetOnSignboard).toBeGreaterThanOrEqual(4.5);
    expect(inkOnMilestone).toBeGreaterThanOrEqual(4.5);
    expect(sheetOnBrake).toBeGreaterThanOrEqual(4.5);
  });
});
