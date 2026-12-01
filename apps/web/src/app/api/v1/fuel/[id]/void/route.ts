import type { NextRequest } from "next/server";
import { createVoidFuelHandler } from "@/lib/api/fuel-handlers";

const postHandler = createVoidFuelHandler();

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return postHandler(request, context);
}
