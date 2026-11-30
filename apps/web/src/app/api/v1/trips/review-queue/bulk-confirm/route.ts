import type { NextRequest } from "next/server";
import { createBulkConfirmReviewsHandler } from "@/lib/api/trip-handlers";

const handler = createBulkConfirmReviewsHandler();

export function POST(request: NextRequest) {
  return handler(request);
}
