import type { NextRequest } from "next/server";
import { createUpdateFuelHandler } from "@/lib/api/fuel-handlers";

const patchHandler = createUpdateFuelHandler();

export function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return patchHandler(request, context);
}
