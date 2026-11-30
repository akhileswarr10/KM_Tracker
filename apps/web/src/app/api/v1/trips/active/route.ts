import type { NextRequest } from "next/server";
import { createActiveTripHandler } from "@/lib/api/trip-handlers";

const handler = createActiveTripHandler();

export function GET(request: NextRequest) {
  return handler(request);
}
