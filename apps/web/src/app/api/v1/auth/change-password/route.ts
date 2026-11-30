import type { NextRequest } from "next/server";
import { createChangePasswordHandler } from "@/lib/api/auth-handlers";

const handler = createChangePasswordHandler();

export function POST(request: NextRequest) {
  return handler(request);
}
