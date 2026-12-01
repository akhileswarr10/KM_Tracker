import type { NextRequest } from "next/server";
import { createVehicleOdometerTimelineHandler } from "@/lib/api/vehicle-handlers";

const getHandler = createVehicleOdometerTimelineHandler();

export function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return getHandler(request, context);
}
