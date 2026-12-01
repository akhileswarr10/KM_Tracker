import type { NextRequest } from "next/server";
import { createListAuditLogsHandler } from "@/lib/api/audit-handlers";

const getHandler = createListAuditLogsHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}
