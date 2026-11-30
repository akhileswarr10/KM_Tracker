import type { NextRequest } from "next/server";
import { createDeactivateVehicleHandler } from "@/lib/api/vehicle-handlers";

const handler = createDeactivateVehicleHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handler(request, context);
}
