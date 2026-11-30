import type { NextRequest } from "next/server";
import { createLoginHandler } from "@/lib/api/auth-handlers";

const handler = createLoginHandler();

export function POST(request: NextRequest) {
  return handler(request);
}
