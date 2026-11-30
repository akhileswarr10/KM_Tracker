import type { NextRequest } from "next/server";
import { createDeactivateUserHandler } from "@/lib/api/user-handlers";

const handler = createDeactivateUserHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handler(request, context);
}
