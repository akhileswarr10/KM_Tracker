import type { NextRequest } from "next/server";
import {
  createCreateExpenseHandler,
  createListExpensesHandler,
} from "@/lib/api/expense-handlers";

const getHandler = createListExpensesHandler();
const postHandler = createCreateExpenseHandler();

export function GET(request: NextRequest) {
  return getHandler(request);
}

export function POST(request: NextRequest) {
  return postHandler(request);
}
