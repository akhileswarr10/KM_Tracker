import { z } from "zod";

const dateOrDatetimeSchema = z.union([
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format"),
  z.string().datetime(),
]);

export const vehicleReportQuerySchema = z.object({
  from: dateOrDatetimeSchema.optional(),
  to: dateOrDatetimeSchema.optional(),
  vehicleId: z.string().uuid().optional(),
});

export const driverReportQuerySchema = z.object({
  from: dateOrDatetimeSchema.optional(),
  to: dateOrDatetimeSchema.optional(),
  driverId: z.string().uuid().optional(),
});

export const dailyReportQuerySchema = z.object({
  from: dateOrDatetimeSchema.optional(),
  to: dateOrDatetimeSchema.optional(),
  groupBy: z.enum(["day", "week", "month"]).default("day"),
});

export const expenseReportQuerySchema = z.object({
  from: dateOrDatetimeSchema.optional(),
  to: dateOrDatetimeSchema.optional(),
  groupBy: z.enum(["category", "month", "vehicle"]).default("category"),
});

export interface DistanceBucketsDto {
  tripCount: number;
  verifiedKm: number;
  unverifiedKm: number;
  unresolvedCount: number;
  unresolvedUpperBoundKm: number;
}

export interface VehicleReportRowDto extends DistanceBucketsDto {
  vehicleId: string;
  registrationNo: string;
  name: string;
  expenseTotal: string;
}

export interface DriverReportRowDto extends DistanceBucketsDto {
  driverId: string;
  driverName: string;
  loginId: string;
}

export interface PeriodReportRowDto extends DistanceBucketsDto {
  period: string;
}

export interface ExpenseReportRowDto {
  key: string;
  label: string;
  count: number;
  totalAmount: string;
}
