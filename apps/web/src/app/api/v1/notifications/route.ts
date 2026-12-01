import type { NextRequest } from "next/server";
import { createListNotificationsHandler } from "@/lib/api/alert-handlers";

const getHandler = createListNotificationsHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}
