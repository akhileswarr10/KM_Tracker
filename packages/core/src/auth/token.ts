import { createHash, randomBytes } from "node:crypto";
import type { SessionKind } from "@vkm/db";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Session lifetimes per docs/ARCHITECTURE.md section 6:
 * 7 days for WEB, 30 days for MOBILE.
 */
export const SESSION_LIFETIME_MS: Record<SessionKind, number> = {
  WEB: 7 * DAY_MS,
  MOBILE: 30 * DAY_MS,
};

/**
 * Compute the SHA-256 hex digest of a raw session token.
 * Only the digest is persisted in the database.
 */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Generate a 32-byte random base64url session token and its SHA-256 hash.
 */
export function generateSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: hashSessionToken(token),
  };
}
