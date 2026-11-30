import type { NextRequest } from "next/server";
import { createUpdateUserHandler } from "@/lib/api/user-handlers";

const patchHandler = createUpdateUserHandler();

export function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return patchHandler(request, context);
}
