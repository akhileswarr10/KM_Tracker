import type { NextRequest } from "next/server";
import { createCreateUserHandler, createListUsersHandler } from "@/lib/api/user-handlers";

const listHandler = createListUsersHandler();
const createHandler = createCreateUserHandler();

export function GET(request: NextRequest) {
  return listHandler(request);
}

export function POST(request: NextRequest) {
  return createHandler(request);
}
