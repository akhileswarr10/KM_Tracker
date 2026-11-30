export { hashPassword, verifyPassword } from "./password";
export {
  generateSessionToken,
  hashSessionToken,
  SESSION_LIFETIME_MS,
} from "./token";
export {
  hmacRateLimitKey,
  assertNotRateLimited,
  recordFailedLoginAttempt,
  clearRateLimit,
  DEFAULT_RATE_LIMIT_CONFIG,
  type RateLimitConfig,
} from "./rate-limit";
export {
  requireAuth,
  requireRole,
  requireAdmin,
  requireDriver,
  type AuthenticatedUser,
  type ServiceContext,
  type GuardOptions,
} from "./guards";
export {
  login,
  resolveSession,
  logout,
  changePassword,
  type AuthDeps,
  type LoginContext,
  type LoginInput,
  type LoginResult,
  type ResolvedSession,
  type ChangePasswordContext,
  type ChangePasswordInput,
} from "./service";
