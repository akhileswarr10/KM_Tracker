import type { NextRequest } from "next/server";
import { createAdminCloseTripHandler } from "@/lib/api/trip-handlers";

const postHandler = createAdminCloseTripHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return postHandler(request, context);
}
