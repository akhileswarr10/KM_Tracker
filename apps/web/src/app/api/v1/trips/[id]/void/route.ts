import type { NextRequest } from "next/server";
import { createVoidTripHandler } from "@/lib/api/trip-handlers";

const handler = createVoidTripHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handler(request, context);
}
