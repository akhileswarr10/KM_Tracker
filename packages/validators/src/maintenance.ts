import { z } from "zod";
import { moneyDecimalStringSchema } from "./expense";

export const maintenanceExpenseCategorySchema = z.enum(["MAINTENANCE", "REPAIRS"]);

const isoDateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format");

export const createMaintenanceSchema = z.object({
  vehicleId: z.string().uuid("Select a valid vehicle"),
  type: z.string().trim().min(1, "Service type is required").max(100),
  serviceDate: isoDateOnlySchema,
  odometerKm: z.coerce
    .number({ invalid_type_error: "Enter a whole number for odometer" })
    .int("Odometer reading must be a whole number")
    .min(0, "Odometer reading cannot be negative"),
  cost: moneyDecimalStringSchema.optional(),
  expenseCategory: maintenanceExpenseCategorySchema.default("MAINTENANCE"),
  provider: z.string().trim().max(150).optional(),
  nextServiceKm: z.coerce.number().int().min(0).nullable().optional(),
  nextServiceDate: isoDateOnlySchema.nullable().optional(),
  description: z.string().trim().max(500).optional(),
  receiptAttachmentId: z.string().uuid().optional(),
});

export type CreateMaintenanceRequest = z.input<typeof createMaintenanceSchema>;

export const updateMaintenanceSchema = z.object({
  type: z.string().trim().min(1).max(100).optional(),
  serviceDate: isoDateOnlySchema.optional(),
  odometerKm: z.coerce.number().int().min(0).optional(),
  cost: moneyDecimalStringSchema.nullable().optional(),
  expenseCategory: maintenanceExpenseCategorySchema.optional(),
  provider: z.string().trim().max(150).nullable().optional(),
  nextServiceKm: z.coerce.number().int().min(0).nullable().optional(),
  nextServiceDate: isoDateOnlySchema.nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
});

export type UpdateMaintenanceRequest = z.input<typeof updateMaintenanceSchema>;

export const listMaintenanceQuerySchema = z.object({
  vehicleId: z.string().uuid().optional(),
  from: isoDateOnlySchema.optional(),
  to: isoDateOnlySchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export interface MaintenanceRecordDto {
  id: string;
  vehicleId: string;
  type: string;
  serviceDate: string;
  odometerKm: number;
  expenseId: string | null;
  cost: string | null;
  expenseCategory: "MAINTENANCE" | "REPAIRS" | null;
  provider: string | null;
  nextServiceKm: number | null;
  nextServiceDate: string | null;
  description: string | null;
  dueSoon: boolean;
  dueByKm: boolean;
  dueByDate: boolean;
  createdAt: string;
  vehicle?: {
    id: string;
    registrationNo: string;
    name: string;
    currentOdometer: number;
  };
  attachments?: Array<{ id: string; kind: string; mime: string }>;
}
