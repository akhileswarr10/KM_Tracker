import { createCreateExpenseHandler, createListExpensesHandler } from "@/lib/api/expense-handlers";

export const GET = createListExpensesHandler();
export const POST = createCreateExpenseHandler();
