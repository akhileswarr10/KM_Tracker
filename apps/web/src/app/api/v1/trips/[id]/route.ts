import type { NextRequest } from "next/server";
import { createGetTripHandler } from "@/lib/api/trip-handlers";

const handler = createGetTripHandler();

export function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handler(request, context);
}
