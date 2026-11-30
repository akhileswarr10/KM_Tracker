export const colors = {
  chalk: "#EEF1F0",
  sheet: "#FBFCFB",
  ink: "#16252A",
  slate: "#5A6A70",
  signboard: "#0F6B4B",
  milestone: "#E3B01C",
  brake: "#B3261E",
  rule: "rgba(22, 37, 42, 0.14)",
} as const;

export type ColorToken = keyof typeof colors;

export const radius = {
  input: "3px",
  button: "3px",
  panel: "6px",
  dialog: "10px",
  sheet: "10px",
  dot: "9999px",
} as const;

export type RadiusToken = keyof typeof radius;

export const typeScale = {
  13: { fontSize: "13px", lineHeight: "18px" },
  14: { fontSize: "14px", lineHeight: "20px" },
  15: { fontSize: "15px", lineHeight: "22px" },
  16: { fontSize: "16px", lineHeight: "24px" },
  19: { fontSize: "19px", lineHeight: "26px" },
  23: { fontSize: "23px", lineHeight: "30px" },
  28: { fontSize: "28px", lineHeight: "34px" },
  34: { fontSize: "34px", lineHeight: "40px" },
} as const;

export type TypeScaleStep = keyof typeof typeScale;

export const fonts = {
  body: "var(--font-barlow), system-ui, -apple-system, sans-serif",
  condensed: "var(--font-barlow-condensed), sans-serif",
} as const;

export const spacing = {
  0: "0px",
  1: "4px",
  2: "8px",
  3: "12px",
  4: "16px",
  5: "20px",
  6: "24px",
  8: "32px",
  10: "40px",
  12: "48px",
  16: "64px",
} as const;

export const focusRing = {
  width: "2px",
  offset: "2px",
  color: colors.signboard,
  style: "solid",
} as const;

export const tokens = {
  colors,
  radius,
  typeScale,
  fonts,
  spacing,
  focusRing,
} as const;

export default tokens;
