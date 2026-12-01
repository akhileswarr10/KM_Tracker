import type { NextRequest } from "next/server";
import { createConfirmAttachmentHandler } from "@/lib/api/attachment-handlers";

const postHandler = createConfirmAttachmentHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return postHandler(request, context);
}
