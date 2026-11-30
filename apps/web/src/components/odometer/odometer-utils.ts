export interface OdometerCellToken {
  kind: "digit" | "sep";
  char: string;
}

export interface OdometerRangeResult {
  valid: boolean;
  status: "empty" | "too_low" | "out_of_range" | "ok";
  message: string | null;
}

const MAX_DIGITS = 7;

/**
 * Strip non-digits from pasted or typed odometer input and cap at 7 digits.
 */
export function sanitizeOdometerInput(raw: string): string {
  const digitsOnly = raw.replace(/\D+/g, "");
  if (digitsOnly.length === 0) {
    return "";
  }
  const normalized = digitsOnly.replace(/^0+(?=\d)/, "");
  return normalized.slice(0, MAX_DIGITS);
}

/**
 * Parse sanitized digit string to an integer km value, or null when empty.
 */
export function parseOdometerDigits(digits: string): number | null {
  if (digits.length === 0) {
    return null;
  }
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Convert a digit string into condensed display cells with thousands grouping (e.g. 25,150).
 */
export function formatOdometerCells(digits: string): OdometerCellToken[] {
  if (digits.length === 0) {
    return [];
  }
  const tokens: OdometerCellToken[] = [];
  const len = digits.length;
  for (let i = 0; i < len; i++) {
    const remaining = len - i;
    if (i > 0 && remaining % 3 === 0) {
      tokens.push({ kind: "sep", char: "," });
    }
    tokens.push({ kind: "digit", char: digits[i]! });
  }
  return tokens;
}

/**
 * Validate an odometer reading against [minKm, maxKm] with DESIGN_BRIEF-compliant copy.
 */
export function validateOdometerRange(
  value: number | null,
  minKm: number,
  maxKm?: number | null,
): OdometerRangeResult {
  if (value === null) {
    return {
      valid: false,
      status: "empty",
      message: "Enter the reading on the odometer (km).",
    };
  }
  if (value < minKm) {
    return {
      valid: false,
      status: "too_low",
      message: `That reading is lower than the last one for this vehicle (${minKm.toLocaleString("en-IN")} km). Check the odometer and try again.`,
    };
  }
  if (maxKm !== undefined && maxKm !== null && value > maxKm) {
    return {
      valid: false,
      status: "out_of_range",
      message: `That reading is higher than the allowed limit (${maxKm.toLocaleString("en-IN")} km). Check the odometer and try again.`,
    };
  }
  return {
    valid: true,
    status: "ok",
    message: null,
  };
}
