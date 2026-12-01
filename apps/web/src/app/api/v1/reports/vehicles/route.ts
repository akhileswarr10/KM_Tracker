import type { NextRequest } from "next/server";
import { createVehicleReportHandler } from "@/lib/api/report-handlers";

const handler = createVehicleReportHandler();

export function GET(request: NextRequest) {
  return handler(request);
}
