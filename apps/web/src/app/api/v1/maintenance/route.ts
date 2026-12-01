import type { NextRequest } from "next/server";
import {
  createCreateMaintenanceHandler,
  createListMaintenanceHandler,
} from "@/lib/api/maintenance-handlers";

const getHandler = createListMaintenanceHandler();
const postHandler = createCreateMaintenanceHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}

export function POST(request: NextRequest) {
  return postHandler(request);
}
