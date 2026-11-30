import type { PrismaClient, SessionKind } from "@vkm/db";
import { AppError } from "../errors";
import { type Logger } from "../logger";
import type { AuthenticatedUser } from "./guards";
import { hashPassword, verifyPassword } from "./password";
import {
  assertNotRateLimited,
  clearRateLimit,
  DEFAULT_RATE_LIMIT_CONFIG,
  hmacRateLimitKey,
  recordFailedLoginAttempt,
  type RateLimitConfig,
} from "./rate-limit";
import { generateSessionToken, hashSessionToken, SESSION_LIFETIME_MS } from "./token";

// Valid argon2id dummy hash used to equalize timing when loginId is not found.
const DUMMY_ARGON2_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export interface AuthDeps {
  prisma: PrismaClient;
  rateLimitSecret: string;
  rateLimitConfig?: RateLimitConfig;
  logger?: Logger;
}

export interface LoginContext {
  requestId: string;
  ip?: string;
  userAgent?: string;
  now?: Date;
}

export interface LoginInput {
  loginId: string;
  password: string;
  client: SessionKind;
}

export interface LoginResult {
  token: string;
  expiresAt: Date;
  kind: SessionKind;
  user: {
    id: string;
    loginId: string;
    name: string;
    role: AuthenticatedUser["role"];
    mustChangePassword: boolean;
  };
}

export interface ResolvedSession {
  user: AuthenticatedUser;
  session: {
    id: string;
    kind: SessionKind;
    expiresAt: Date;
    lastUsedAt: Date;
  };
}

export interface ChangePasswordContext {
  userId: string;
  sessionId: string;
  requestId: string;
  now?: Date;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

/**
 * Authenticate a user by loginId and password, enforcing in-DB rate limiting
 * and auditing failed logins (AU-1). Never logs passwords or tokens.
 */
export async function login(
  deps: AuthDeps,
  ctx: LoginContext,
  input: LoginInput,
): Promise<LoginResult> {
  const now = ctx.now ?? new Date();
  const rateLimitConfig = deps.rateLimitConfig ?? DEFAULT_RATE_LIMIT_CONFIG;
  const normalizedLoginId = input.loginId.trim();

  const loginIdKey = hmacRateLimitKey("loginId", normalizedLoginId, deps.rateLimitSecret);
  const ipKey =
    ctx.ip !== undefined && ctx.ip !== ""
      ? hmacRateLimitKey("ip", ctx.ip, deps.rateLimitSecret)
      : null;
  const allKeys = ipKey !== null ? [loginIdKey, ipKey] : [loginIdKey];

  try {
    await assertNotRateLimited(deps.prisma, allKeys, now);
  } catch (err) {
    // AU-1: failed login due to rate limit
    await deps.prisma.auditLog.create({
      data: {
        actorId: null,
        action: "LOGIN_FAILED",
        entityType: "User",
        entityId: normalizedLoginId,
        reason: "RATE_LIMITED",
        requestId: ctx.requestId,
      },
    });
    deps.logger?.warn({ loginId: normalizedLoginId }, "Login blocked by rate limit");
    throw err;
  }

  const user = await deps.prisma.user.findUnique({
    where: { loginId: normalizedLoginId },
  });

  if (!user) {
    await verifyPassword(DUMMY_ARGON2_HASH, input.password);
    await recordFailedLoginAttempt(deps.prisma, allKeys, now, rateLimitConfig);
    await deps.prisma.auditLog.create({
      data: {
        actorId: null,
        action: "LOGIN_FAILED",
        entityType: "User",
        entityId: normalizedLoginId,
        reason: "INVALID_CREDENTIALS",
        requestId: ctx.requestId,
      },
    });
    deps.logger?.info({ loginId: normalizedLoginId }, "Failed login: unknown loginId");
    throw new AppError("UNAUTHENTICATED", "Invalid credentials");
  }

  const passwordValid = await verifyPassword(user.passwordHash, input.password);
  if (!user.isActive || !passwordValid) {
    const reason = !user.isActive ? "USER_INACTIVE" : "INVALID_CREDENTIALS";
    await recordFailedLoginAttempt(deps.prisma, allKeys, now, rateLimitConfig);
    await deps.prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "LOGIN_FAILED",
        entityType: "User",
        entityId: user.id,
        reason,
        requestId: ctx.requestId,
      },
    });
    deps.logger?.info({ userId: user.id, reason }, "Failed login");
    throw new AppError("UNAUTHENTICATED", "Invalid credentials");
  }

  await clearRateLimit(deps.prisma, [loginIdKey]);

  const { token, tokenHash } = generateSessionToken();
  const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS[input.client]);

  await deps.prisma.session.create({
    data: {
      userId: user.id,
      tokenHash,
      kind: input.client,
      expiresAt,
      lastUsedAt: now,
      userAgent: ctx.userAgent ?? null,
      ip: ctx.ip ?? null,
    },
  });

  deps.logger?.info({ userId: user.id, kind: input.client }, "User logged in");

  return {
    token,
    expiresAt,
    kind: input.client,
    user: {
      id: user.id,
      loginId: user.loginId,
      name: user.name,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    },
  };
}

/**
 * Resolve a raw session token (from cookie or Bearer header) to the active user and session.
 * Slides `lastUsedAt` and `expiresAt` on valid access. Returns null if invalid, expired,
 * revoked, or belonging to a deactivated user.
 */
export async function resolveSession(
  prisma: PrismaClient,
  token: string,
  now: Date = new Date(),
): Promise<ResolvedSession | null> {
  if (!token) {
    return null;
  }

  const tokenHash = hashSessionToken(token);
  const session = await prisma.session.findFirst({
    where: { tokenHash },
    include: { user: true },
  });

  if (!session) {
    return null;
  }
  if (session.revokedAt !== null) {
    return null;
  }
  if (session.expiresAt.getTime() <= now.getTime()) {
    return null;
  }
  if (!session.user.isActive) {
    return null;
  }

  const nextExpiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS[session.kind]);
  await prisma.session.update({
    where: { id: session.id },
    data: {
      lastUsedAt: now,
      expiresAt: nextExpiresAt,
    },
  });

  return {
    user: {
      id: session.user.id,
      loginId: session.user.loginId,
      name: session.user.name,
      role: session.user.role,
      phone: session.user.phone,
      isActive: session.user.isActive,
      mustChangePassword: session.user.mustChangePassword,
    },
    session: {
      id: session.id,
      kind: session.kind,
      expiresAt: nextExpiresAt,
      lastUsedAt: now,
    },
  };
}

/**
 * Revoke the current session (logout).
 */
export async function logout(
  prisma: PrismaClient,
  sessionId: string,
  now: Date = new Date(),
): Promise<void> {
  await prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: now },
  });
}

/**
 * Change the authenticated user's password, clear mustChangePassword,
 * revoke all other active sessions, and write an audit log entry.
 */
export async function changePassword(
  prisma: PrismaClient,
  ctx: ChangePasswordContext,
  input: ChangePasswordInput,
): Promise<void> {
  const now = ctx.now ?? new Date();
  const user = await prisma.user.findUnique({ where: { id: ctx.userId } });
  if (!user || !user.isActive) {
    throw new AppError("UNAUTHENTICATED", "Account not found or deactivated");
  }

  const valid = await verifyPassword(user.passwordHash, input.currentPassword);
  if (!valid) {
    throw new AppError("UNAUTHENTICATED", "Current password is incorrect");
  }

  const newHash = await hashPassword(input.newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newHash,
        mustChangePassword: false,
      },
    });

    await tx.session.updateMany({
      where: {
        userId: user.id,
        id: { not: ctx.sessionId },
        revokedAt: null,
      },
      data: { revokedAt: now },
    });

    await tx.auditLog.create({
      data: {
        actorId: user.id,
        action: "PASSWORD_CHANGED",
        entityType: "User",
        entityId: user.id,
        requestId: ctx.requestId,
      },
    });
  });
}
