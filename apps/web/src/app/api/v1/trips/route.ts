import type { NextRequest } from "next/server";
import { createListTripsHandler, createStartTripHandler } from "@/lib/api/trip-handlers";

const listHandler = createListTripsHandler();
const startHandler = createStartTripHandler();

export function GET(request: NextRequest) {
  return listHandler(request);
}

export function POST(request: NextRequest) {
  return startHandler(request);
}
