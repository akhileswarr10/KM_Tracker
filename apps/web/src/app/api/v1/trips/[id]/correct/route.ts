import type { NextRequest } from "next/server";
import { createCorrectTripHandler } from "@/lib/api/trip-handlers";

const handler = createCorrectTripHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handler(request, context);
}
