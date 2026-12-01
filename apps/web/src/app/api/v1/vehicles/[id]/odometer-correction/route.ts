import type { NextRequest } from "next/server";
import { createVehicleOdometerCorrectionHandler } from "@/lib/api/vehicle-handlers";

const postHandler = createVehicleOdometerCorrectionHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return postHandler(request, context);
}
