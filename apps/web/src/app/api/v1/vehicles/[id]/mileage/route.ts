import type { NextRequest } from "next/server";
import { createVehicleMileageHandler } from "@/lib/api/vehicle-handlers";

const getHandler = createVehicleMileageHandler();

export function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return getHandler(request, context);
}
