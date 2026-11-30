import type { NextRequest } from "next/server";
import {
  createGetVehicleHandler,
  createUpdateVehicleHandler,
} from "@/lib/api/vehicle-handlers";

const getHandler = createGetVehicleHandler();
const patchHandler = createUpdateVehicleHandler();

export function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return getHandler(request, context);
}

export function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return patchHandler(request, context);
}
