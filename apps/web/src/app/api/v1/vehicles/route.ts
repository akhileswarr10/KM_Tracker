import type { NextRequest } from "next/server";
import {
  createCreateVehicleHandler,
  createListVehiclesHandler,
} from "@/lib/api/vehicle-handlers";

const listHandler = createListVehiclesHandler();
const createHandler = createCreateVehicleHandler();

export function GET(request: NextRequest) {
  return listHandler(request);
}

export function POST(request: NextRequest) {
  return createHandler(request);
}
