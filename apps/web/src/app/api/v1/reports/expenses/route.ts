import type { NextRequest } from "next/server";
import { createExpenseReportHandler } from "@/lib/api/report-handlers";

const handler = createExpenseReportHandler();

export function GET(request: NextRequest) {
  return handler(request);
}
