import type { NextRequest } from "next/server";
import { createResolveReviewHandler } from "@/lib/api/trip-handlers";

const handler = createResolveReviewHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handler(request, context);
}
