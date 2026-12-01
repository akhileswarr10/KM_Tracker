import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import {
  AppError,
  createLogger,
  isAppError,
  reportUnhandledError,
  requireAuth,
  requireRole,
  resolveSession,
  type AuthenticatedUser,
  type Logger,
} from "@vkm/core";
import { getPrismaClient, type Prisma, type PrismaClient } from "@vkm/db";
import { SESSION_COOKIE_NAME } from "./cookies";

export type AuthMode = "public" | "required";
export type AuthSource = "cookie" | "bearer" | "none";

export interface ApiContext<TBody> {
  request: NextRequest;
  requestId: string;
  prisma: PrismaClient;
  logger: Logger;
  user: AuthenticatedUser | null;
  sessionId: string | null;
  authSource: AuthSource;
  body: TBody;
  params: Record<string, string>;
}

export interface ApiHandlerResult<TData = unknown> {
  data: TData;
  meta?: {
    page: number;
    pageSize: number;
    total: number;
  };
  status?: number;
  headers?: Record<string, string>;
  /** Optional hook to mutate the NextResponse (e.g. setting/clearing httpOnly cookies). */
  onResponse?: (response: NextResponse) => void;
}

export interface WithApiRateLimit {
  keyPrefix: string;
  maxRequests: number;
  windowMs: number;
}

export interface WithApiOptions<TSchema extends z.ZodTypeAny | undefined = undefined> {
  auth?: AuthMode;
  requiredRole?: "ADMIN" | "DRIVER";
  allowMustChangePassword?: boolean;
  bodySchema?: TSchema;
  idempotent?: boolean;
  routeKey?: string;
  prisma?: PrismaClient;
  rateLimit?: WithApiRateLimit;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

function extractBearerToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (!header) {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

function getExpectedHost(request: NextRequest): string | null {
  return (
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    (request.nextUrl.host || null)
  );
}

function verifyCsrfOrigin(request: NextRequest): void {
  const origin = request.headers.get("origin");
  const expectedHost = getExpectedHost(request);
  if (!origin || !expectedHost) {
    throw new AppError("FORBIDDEN", "Missing Origin header for cookie-authenticated request");
  }
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AppError("FORBIDDEN", "Invalid Origin header");
  }
  if (originHost !== expectedHost) {
    throw new AppError("FORBIDDEN", "Origin mismatch");
  }
}

function hashRequestBody(rawText: string): string {
  return createHash("sha256").update(rawText, "utf8").digest("hex");
}

function errorResponse(err: AppError, requestId: string): NextResponse {
  const res = NextResponse.json(err.toJSON(), { status: err.status });
  res.headers.set("X-Request-Id", requestId);
  return res;
}

export function withApi<TSchema extends z.ZodTypeAny | undefined = undefined>(
  options: WithApiOptions<TSchema>,
  handler: (
    ctx: ApiContext<TSchema extends z.ZodTypeAny ? z.output<TSchema> : undefined>,
  ) => Promise<ApiHandlerResult>,
): (
  request: NextRequest,
  routeContext?: { params: Promise<Record<string, string>> },
) => Promise<NextResponse> {
  return async (
    request: NextRequest,
    routeContext?: { params: Promise<Record<string, string>> },
  ): Promise<NextResponse> => {
    const incomingRequestId = request.headers.get("x-request-id")?.trim();
    const requestId =
      incomingRequestId && incomingRequestId.length <= 64 ? incomingRequestId : randomUUID();
    const logger = createLogger({ requestId });

    try {
      const prisma = options.prisma ?? getPrismaClient();
      const bearerToken = extractBearerToken(request);
      const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;

      let authSource: AuthSource = "none";
      let token: string | null = null;
      if (bearerToken) {
        authSource = "bearer";
        token = bearerToken;
      } else if (cookieToken) {
        authSource = "cookie";
        token = cookieToken;
      }

      if (authSource === "cookie" && MUTATING_METHODS.has(request.method.toUpperCase())) {
        verifyCsrfOrigin(request);
      }

      let user: AuthenticatedUser | null = null;
      let sessionId: string | null = null;
      if (token) {
        const resolved = await resolveSession(prisma, token);
        if (resolved) {
          user = resolved.user;
          sessionId = resolved.session.id;
        }
      }

      if ((options.auth ?? "required") === "required") {
        user = requireAuth(user, {
          allowMustChangePassword: options.allowMustChangePassword ?? false,
        });
        if (options.requiredRole) {
          requireRole({ user }, [options.requiredRole]);
        }
      }

      if (options.rateLimit) {
        const subject =
          user?.id ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "anon";
        const bucketKey = `${options.rateLimit.keyPrefix}:${subject}`;
        const now = new Date();
        const existingBucket = await prisma.rateLimitBucket.findUnique({
          where: { key: bucketKey },
        });
        if (
          !existingBucket ||
          now.getTime() - existingBucket.windowStart.getTime() >= options.rateLimit.windowMs
        ) {
          await prisma.rateLimitBucket.upsert({
            where: { key: bucketKey },
            create: { key: bucketKey, count: 1, windowStart: now, blockedUntil: null },
            update: { count: 1, windowStart: now, blockedUntil: null },
          });
        } else if (existingBucket.count >= options.rateLimit.maxRequests) {
          throw new AppError("RATE_LIMITED", "Too many requests. Try again shortly.");
        } else {
          await prisma.rateLimitBucket.update({
            where: { key: bucketKey },
            data: { count: { increment: 1 } },
          });
        }
      }

      let rawBodyText = "";
      let parsedBody: unknown = undefined;
      if (options.bodySchema) {
        rawBodyText = await request.text();
        let jsonBody: unknown;
        try {
          jsonBody = rawBodyText.length > 0 ? JSON.parse(rawBodyText) : {};
        } catch {
          throw new AppError("VALIDATION_FAILED", "Request body must be valid JSON");
        }
        const parsed = options.bodySchema.safeParse(jsonBody);
        if (!parsed.success) {
          throw new AppError("VALIDATION_FAILED", "Validation failed", {
            issues: parsed.error.issues.map((issue) => ({
              path: issue.path.join("."),
              message: issue.message,
            })),
          });
        }
        parsedBody = parsed.data;
      }

      const idempotencyKey = request.headers.get("idempotency-key")?.trim();
      const useIdempotency = Boolean(options.idempotent && idempotencyKey && user);
      const routeIdentifier = options.routeKey ?? `${request.method.toUpperCase()} ${request.nextUrl.pathname}`;
      const requestHash = useIdempotency ? hashRequestBody(rawBodyText) : "";

      if (useIdempotency && user && idempotencyKey) {
        const existing = await prisma.idempotencyKey.findUnique({
          where: {
            userId_key_route: {
              userId: user.id,
              key: idempotencyKey,
              route: routeIdentifier,
            },
          },
        });

        if (existing) {
          const ageMs = Date.now() - existing.createdAt.getTime();
          if (ageMs <= IDEMPOTENCY_TTL_MS) {
            if (existing.requestHash !== requestHash) {
              throw new AppError(
                "IDEMPOTENCY_CONFLICT",
                "Idempotency-Key was already used with a different request body",
              );
            }
            const replay = NextResponse.json(existing.responseBody, {
              status: existing.responseStatus,
            });
            replay.headers.set("X-Request-Id", requestId);
            return replay;
          }
          await prisma.idempotencyKey.delete({ where: { id: existing.id } });
        }
      }

      const params = routeContext?.params ? await routeContext.params : {};

      const result = await handler({
        request,
        requestId,
        prisma,
        logger,
        user,
        sessionId,
        authSource,
        body: parsedBody as TSchema extends z.ZodTypeAny ? z.output<TSchema> : undefined,
        params,
      });

      const status = result.status ?? 200;
      const envelope: { data: unknown; meta?: ApiHandlerResult["meta"] } = {
        data: result.data,
        ...(result.meta !== undefined ? { meta: result.meta } : {}),
      };

      if (useIdempotency && user && idempotencyKey && status >= 200 && status < 300) {
        await prisma.idempotencyKey.create({
          data: {
            userId: user.id,
            key: idempotencyKey,
            route: routeIdentifier,
            requestHash,
            responseStatus: status,
            responseBody: envelope as Prisma.InputJsonValue,
          },
        });
      }

      const response = NextResponse.json(envelope, { status });
      response.headers.set("X-Request-Id", requestId);
      if (result.headers) {
        for (const [k, v] of Object.entries(result.headers)) {
          response.headers.set(k, v);
        }
      }
      result.onResponse?.(response);
      return response;
    } catch (err) {
      if (isAppError(err)) {
        return errorResponse(err, requestId);
      }
      logger.error({ err }, "Unhandled error in API route");
      void reportUnhandledError(err, {
        requestId,
        path: request.nextUrl.pathname,
        log: logger,
      });
      return errorResponse(new AppError("INTERNAL", "An unexpected error occurred"), requestId);
    }
  };
}
