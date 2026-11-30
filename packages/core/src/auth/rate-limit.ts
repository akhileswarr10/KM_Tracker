import { createHmac } from "node:crypto";
import type { PrismaClient } from "@vkm/db";
import { AppError } from "../errors";

export interface RateLimitConfig {
  maxAttempts: number;
  windowMs: number;
  lockoutMs: number;
}

export const DEFAULT_RATE_LIMIT_CONFIG: RateLimitConfig = {
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  lockoutMs: 15 * 60 * 1000,
};

/**
 * Derive an HMAC-SHA256 storage key for a rate-limit bucket using SESSION_SECRET.
 */
export function hmacRateLimitKey(
  scope: "loginId" | "ip",
  identifier: string,
  secret: string,
): string {
  return createHmac("sha256", secret).update(`${scope}:${identifier}`).digest("hex");
}

/**
 * Check whether any of the rate-limit keys is currently blocked.
 * Throws RATE_LIMITED (429) if blocked.
 */
export async function assertNotRateLimited(
  prisma: PrismaClient,
  keys: readonly string[],
  now: Date,
): Promise<void> {
  if (keys.length === 0) {
    return;
  }

  const buckets = await prisma.rateLimitBucket.findMany({
    where: { key: { in: [...keys] } },
  });

  for (const bucket of buckets) {
    if (bucket.blockedUntil !== null && bucket.blockedUntil.getTime() > now.getTime()) {
      throw new AppError(
        "RATE_LIMITED",
        "Too many failed login attempts. Try again later.",
        { retryAfterSeconds: Math.ceil((bucket.blockedUntil.getTime() - now.getTime()) / 1000) },
      );
    }
  }
}

/**
 * Record a failed login attempt for each key inside a transaction,
 * resetting stale windows and setting blockedUntil once maxAttempts is reached.
 */
export async function recordFailedLoginAttempt(
  prisma: PrismaClient,
  keys: readonly string[],
  now: Date,
  config: RateLimitConfig = DEFAULT_RATE_LIMIT_CONFIG,
): Promise<void> {
  if (keys.length === 0) {
    return;
  }

  const windowCutoff = now.getTime() - config.windowMs;

  await prisma.$transaction(async (tx) => {
    for (const key of keys) {
      const existing = await tx.rateLimitBucket.findUnique({ where: { key } });

      if (!existing || existing.windowStart.getTime() <= windowCutoff) {
        const nextCount = 1;
        const blockedUntil =
          nextCount >= config.maxAttempts
            ? new Date(now.getTime() + config.lockoutMs)
            : null;
        await tx.rateLimitBucket.upsert({
          where: { key },
          update: { count: nextCount, windowStart: now, blockedUntil },
          create: { key, count: nextCount, windowStart: now, blockedUntil },
        });
        continue;
      }

      const nextCount = existing.count + 1;
      const blockedUntil =
        nextCount >= config.maxAttempts
          ? new Date(now.getTime() + config.lockoutMs)
          : existing.blockedUntil;

      await tx.rateLimitBucket.update({
        where: { key },
        data: { count: nextCount, blockedUntil },
      });
    }
  });
}

/**
 * Clear rate-limit buckets after a successful login.
 */
export async function clearRateLimit(
  prisma: PrismaClient,
  keys: readonly string[],
): Promise<void> {
  if (keys.length === 0) {
    return;
  }
  await prisma.rateLimitBucket.deleteMany({
    where: { key: { in: [...keys] } },
  });
}
