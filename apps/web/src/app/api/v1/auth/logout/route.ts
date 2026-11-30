import type { NextRequest } from "next/server";
import { createLogoutHandler } from "@/lib/api/auth-handlers";

const handler = createLogoutHandler();

export function POST(request: NextRequest) {
  return handler(request);
}
