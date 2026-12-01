import type { NextRequest } from "next/server";
import { createGetAdminDashboardHandler } from "@/lib/api/dashboard-handlers";

const getHandler = createGetAdminDashboardHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}
