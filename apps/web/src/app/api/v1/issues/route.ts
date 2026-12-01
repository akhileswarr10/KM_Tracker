import type { NextRequest } from "next/server";
import {
  createListIssuesHandler,
  createReportIssueHandler,
} from "@/lib/api/handover-issue-handlers";

const getHandler = createListIssuesHandler();
const postHandler = createReportIssueHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}

export function POST(request: NextRequest) {
  return postHandler(request);
}
