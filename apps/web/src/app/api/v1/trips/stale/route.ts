import type { NextRequest } from "next/server";
import { createStaleTripsHandler } from "@/lib/api/trip-handlers";

const getHandler = createStaleTripsHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}
