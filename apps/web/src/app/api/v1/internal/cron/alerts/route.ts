import type { NextRequest } from "next/server";
import { createCronAlertsHandler } from "@/lib/api/alert-handlers";

const getHandler = createCronAlertsHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}
