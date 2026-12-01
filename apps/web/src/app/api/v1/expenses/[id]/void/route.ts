import type { NextRequest } from "next/server";
import { createVoidExpenseHandler } from "@/lib/api/expense-handlers";

const postHandler = createVoidExpenseHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return postHandler(request, context);
}
