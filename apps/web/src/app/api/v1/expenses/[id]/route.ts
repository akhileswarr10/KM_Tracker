import type { NextRequest } from "next/server";
import { createUpdateExpenseHandler } from "@/lib/api/expense-handlers";

const patchHandler = createUpdateExpenseHandler();

export function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return patchHandler(request, context);
}
