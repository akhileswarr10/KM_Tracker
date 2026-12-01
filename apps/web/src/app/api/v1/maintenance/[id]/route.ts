import type { NextRequest } from "next/server";
import { createUpdateMaintenanceHandler } from "@/lib/api/maintenance-handlers";

const patchHandler = createUpdateMaintenanceHandler();

export function PATCH(
  request: NextRequest,
  context: { params: Promise<Record<string, string>> },
) {
  return patchHandler(request, context);
}
