import type { NextRequest } from "next/server";
import {
  createCreateHandoverHandler,
  createListHandoversHandler,
} from "@/lib/api/handover-issue-handlers";

const getHandler = createListHandoversHandler();
const postHandler = createCreateHandoverHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}

export function POST(request: NextRequest) {
  return postHandler(request);
}
