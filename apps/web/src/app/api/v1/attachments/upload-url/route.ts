import type { NextRequest } from "next/server";
import { createRequestUploadUrlHandler } from "@/lib/api/attachment-handlers";

const postHandler = createRequestUploadUrlHandler();

export function POST(request: NextRequest) {
  return postHandler(request);
}
