import type { NextRequest } from "next/server";
import { createDriverReportHandler } from "@/lib/api/report-handlers";

const handler = createDriverReportHandler();

export function GET(request: NextRequest) {
  return handler(request);
}
