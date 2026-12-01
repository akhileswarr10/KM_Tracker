import type { NextRequest } from "next/server";
import { createEndTripUnknownHandler } from "@/lib/api/trip-handlers";

const postHandler = createEndTripUnknownHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return postHandler(request, context);
}
