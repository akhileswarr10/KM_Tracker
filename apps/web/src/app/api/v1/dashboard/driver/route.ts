import type { NextRequest } from "next/server";
import { createGetDriverDashboardHandler } from "@/lib/api/dashboard-handlers";

const getHandler = createGetDriverDashboardHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}
