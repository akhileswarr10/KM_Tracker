import type { NextRequest } from "next/server";
import { createEndTripHandler } from "@/lib/api/trip-handlers";

const handler = createEndTripHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handler(request, context);
}
