import type { NextRequest } from "next/server";
import { createAttachmentUrlHandler } from "@/lib/api/attachment-handlers";

const getHandler = createAttachmentUrlHandler();

export function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return getHandler(request, context);
}
