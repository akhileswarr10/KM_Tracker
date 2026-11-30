import type { NextRequest } from "next/server";
import { createAvailableVehiclesHandler } from "@/lib/api/vehicle-handlers";

const handler = createAvailableVehiclesHandler();

export function GET(request: NextRequest) {
  return handler(request);
}
