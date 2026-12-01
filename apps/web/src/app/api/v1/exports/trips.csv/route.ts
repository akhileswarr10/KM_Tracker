import type { NextRequest } from "next/server";
import { createExportTripsCsvHandler } from "@/lib/api/export-handlers";

const handler = createExportTripsCsvHandler();

export function GET(request: NextRequest) {
  return handler(request);
}
