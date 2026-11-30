import type { NextRequest } from "next/server";
import { createResetUserPasswordHandler } from "@/lib/api/user-handlers";

const handler = createResetUserPasswordHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handler(request, context);
}
