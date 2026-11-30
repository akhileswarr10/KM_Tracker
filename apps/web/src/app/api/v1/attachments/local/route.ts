import type { NextRequest } from "next/server";
import { handleLocalStorageGet, handleLocalStoragePut } from "@/lib/api/attachment-handlers";

export function PUT(request: NextRequest) {
  return handleLocalStoragePut(request);
}

export function GET(request: NextRequest) {
  return handleLocalStorageGet(request);
}
