import type { NextRequest } from "next/server";
import { createDailyReportHandler } from "@/lib/api/report-handlers";

const handler = createDailyReportHandler();

export function GET(request: NextRequest) {
  return handler(request);
}
