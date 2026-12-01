import type { NextRequest } from "next/server";
import { createCreateFuelHandler, createListFuelHandler } from "@/lib/api/fuel-handlers";

const getHandler = createListFuelHandler();
const postHandler = createCreateFuelHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}

export function POST(request: NextRequest) {
  return postHandler(request);
}
