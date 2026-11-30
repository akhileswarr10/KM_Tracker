import type { Role } from "@vkm/db";
import { AppError } from "../errors";

export interface AuthenticatedUser {
  id: string;
  loginId: string;
  name: string;
  role: Role;
  phone?: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
}

export interface ServiceContext {
  user: AuthenticatedUser;
  sessionId: string;
  requestId: string;
}

export interface GuardOptions {
  allowMustChangePassword?: boolean;
}

/**
 * Assert that a caller is authenticated, active, and (unless opted out) has changed
 * any temporary password.
 */
export function requireAuth(
  user: AuthenticatedUser | null | undefined,
  options: GuardOptions = {},
): AuthenticatedUser {
  if (!user) {
    throw new AppError("UNAUTHENTICATED", "Authentication required");
  }
  if (!user.isActive) {
    throw new AppError("UNAUTHENTICATED", "Account is deactivated");
  }
  if (user.mustChangePassword && !options.allowMustChangePassword) {
    throw new AppError(
      "MUST_CHANGE_PASSWORD",
      "You must change your temporary password before continuing",
    );
  }
  return user;
}

/**
 * Assert that the service context holds an authenticated user with one of the allowed roles.
 * Every role-restricted service calls this before performing work.
 */
export function requireRole(
  ctx: { user: AuthenticatedUser | null | undefined },
  allowedRoles: readonly Role[],
  options: GuardOptions = {},
): AuthenticatedUser {
  const user = requireAuth(ctx.user, options);
  if (!allowedRoles.includes(user.role)) {
    throw new AppError("FORBIDDEN", "You do not have permission to perform this action");
  }
  return user;
}

export function requireAdmin(
  ctx: { user: AuthenticatedUser | null | undefined },
  options: GuardOptions = {},
): AuthenticatedUser {
  return requireRole(ctx, ["ADMIN"], options);
}

export function requireDriver(
  ctx: { user: AuthenticatedUser | null | undefined },
  options: GuardOptions = {},
): AuthenticatedUser {
  return requireRole(ctx, ["DRIVER"], options);
}
