import type { NextRequest } from "next/server";
import { createUpdateIssueStatusHandler } from "@/lib/api/handover-issue-handlers";

const patchHandler = createUpdateIssueStatusHandler();

export function PATCH(
  request: NextRequest,
  context: { params: Promise<Record<string, string>> },
) {
  return patchHandler(request, context);
}
