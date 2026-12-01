import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  AppError,
  requireAdmin,
  requireAuth,
  resolveSession,
  streamTripsCsv,
} from "@vkm/core";
import { getPrismaClient, type PrismaClient } from "@vkm/db";
import { listTripsQuerySchema } from "@vkm/validators";

const SESSION_COOKIE_NAME = "vkm_session";

function extractToken(request: NextRequest): string | null {
  const auth = request.headers.get("authorization");
  if (auth && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, "").trim() || null;
  }
  return request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
}

export function createExportTripsCsvHandler(prisma?: PrismaClient) {
  return async (request: NextRequest): Promise<NextResponse> => {
    const requestId = request.headers.get("x-request-id")?.trim() || randomUUID();
    const db = prisma ?? getPrismaClient();

    try {
      const token = extractToken(request);
      const resolved = token ? await resolveSession(db, token) : null;
      const user = requireAuth(resolved?.user ?? null);
      const ctx = {
        user,
        sessionId: resolved?.session.id ?? "",
        requestId,
      };
      requireAdmin(ctx);

      const searchParams = Object.fromEntries(request.nextUrl.searchParams.entries());
      const parsed = listTripsQuerySchema.safeParse(searchParams);
      if (!parsed.success) {
        throw new AppError("VALIDATION_FAILED", "Invalid query parameters", {
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        });
      }

      const generator = streamTripsCsv(db, ctx, parsed.data);
      const encoder = new TextEncoder();

      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const next = await generator.next();
          if (next.done) {
            controller.close();
            return;
          }
          controller.enqueue(encoder.encode(next.value));
        },
        async cancel() {
          await generator.return();
        },
      });

      return new NextResponse(stream, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="trips-export.csv"',
          "x-request-id": requestId,
        },
      });
    } catch (err) {
      if (err instanceof AppError) {
        return NextResponse.json(
          { error: { code: err.code, message: err.message, details: err.details } },
          { status: err.status, headers: { "x-request-id": requestId } },
        );
      }
      return NextResponse.json(
        { error: { code: "INTERNAL", message: "Export failed" } },
        { status: 500, headers: { "x-request-id": requestId } },
      );
    }
  };
}
