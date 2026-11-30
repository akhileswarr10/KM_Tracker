import { z } from "zod";

export const expenseCategorySchema = z.enum([
  "FUEL",
  "MAINTENANCE",
  "REPAIRS",
  "INSURANCE",
  "PUC",
  "TYRES",
  "OTHER",
]);

export const driverExpenseCategorySchema = z.enum(["FUEL", "OTHER"]);

export const moneyDecimalStringSchema = z
  .string({ required_error: "Amount is required" })
  .trim()
  .regex(/^\d+(\.\d{1,2})?$/, "Enter a valid INR amount with up to 2 decimal places")
  .refine((val) => {
    const [whole = "0", frac = ""] = val.split(".");
    const paise = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
    return paise > 0n;
  }, "Amount must be greater than zero");

const isoDateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format");

export const createExpenseSchema = z.object({
  vehicleId: z.string().uuid("Select a valid vehicle"),
  category: expenseCategorySchema,
  amount: moneyDecimalStringSchema,
  expenseDate: isoDateOnlySchema,
  description: z.string().trim().max(500, "Description must be 500 characters or fewer").optional(),
});

export type CreateExpenseRequest = z.input<typeof createExpenseSchema>;
export type ParsedCreateExpenseRequest = z.output<typeof createExpenseSchema>;

export const updateExpenseSchema = z.object({
  vehicleId: z.string().uuid("Select a valid vehicle").optional(),
  category: expenseCategorySchema.optional(),
  amount: moneyDecimalStringSchema.optional(),
  expenseDate: isoDateOnlySchema.optional(),
  description: z
    .string()
    .trim()
    .max(500, "Description must be 500 characters or fewer")
    .nullable()
    .optional(),
});

export type UpdateExpenseRequest = z.input<typeof updateExpenseSchema>;
export type ParsedUpdateExpenseRequest = z.output<typeof updateExpenseSchema>;

export const voidExpenseSchema = z.object({
  reason: z.string().trim().min(1, "Void reason is required").max(500),
});

export type VoidExpenseRequest = z.input<typeof voidExpenseSchema>;

export const listExpensesQuerySchema = z.object({
  vehicleId: z.string().uuid().optional(),
  category: expenseCategorySchema.optional(),
  from: isoDateOnlySchema.optional(),
  to: isoDateOnlySchema.optional(),
  includeVoided: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListExpensesQuery = z.input<typeof listExpensesQuerySchema>;

export interface ExpenseDto {
  id: string;
  vehicleId: string;
  category: z.infer<typeof expenseCategorySchema>;
  amount: string;
  expenseDate: string;
  addedById: string;
  description: string | null;
  voidedAt: string | null;
  voidedById: string | null;
  voidReason: string | null;
  createdAt: string;
  vehicle?: {
    id: string;
    registrationNo: string;
    name: string;
  };
  addedBy?: {
    id: string;
    name: string;
    loginId: string;
  };
}
