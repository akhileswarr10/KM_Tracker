import type { NextRequest } from "next/server";
import { createMeHandler } from "@/lib/api/auth-handlers";

const handler = createMeHandler();

export function GET(request: NextRequest) {
  return handler(request);
}
