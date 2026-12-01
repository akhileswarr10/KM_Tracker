import type { NextRequest } from "next/server";
import { createMarkNotificationReadHandler } from "@/lib/api/alert-handlers";

const postHandler = createMarkNotificationReadHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return postHandler(request, context);
}
