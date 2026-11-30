import type { NextRequest } from "next/server";
import { createReviewQueueHandler } from "@/lib/api/trip-handlers";

const handler = createReviewQueueHandler();

export function GET(request: NextRequest) {
  return handler(request);
}
