import { z } from "zod";

export const tankTypeSchema = z.enum(["FULL", "PARTIAL"]);

export const positiveDecimalTwoDpSchema = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,2})?$/, "Enter a positive number with up to 2 decimal places")
  .refine((val) => {
    const [whole = "0", frac = ""] = val.split(".");
    const scaled = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
    return scaled > 0n;
  }, "Value must be greater than zero");

const isoDateOnlySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format");

export const createFuelSchema = z
  .object({
    vehicleId: z.string().uuid("Select a valid vehicle"),
    odometerKm: z.coerce
      .number({ invalid_type_error: "Enter a whole number for odometer" })
      .int("Odometer reading must be a whole number")
      .min(0, "Odometer reading cannot be negative"),
    filledAt: z.string().datetime().optional(),
    litres: positiveDecimalTwoDpSchema.optional(),
    pricePerLitre: positiveDecimalTwoDpSchema.optional(),
    totalAmount: positiveDecimalTwoDpSchema.optional(),
    tankType: tankTypeSchema,
    atReserve: z.boolean().default(false),
    kmOnReserve: z.coerce
      .number()
      .int("Km on reserve must be a whole number")
      .min(0, "Km on reserve cannot be negative")
      .nullable()
      .optional(),
    notes: z.string().trim().max(500, "Notes must be 500 characters or fewer").optional(),
  })
  .refine(
    (data) => {
      const provided = [data.litres, data.pricePerLitre, data.totalAmount].filter(
        (v) => v !== undefined,
      ).length;
      return provided >= 2;
    },
    {
      message: "Enter at least two of litres, price per litre, and total amount",
      path: ["litres"],
    },
  );

export type CreateFuelRequest = z.input<typeof createFuelSchema>;
export type ParsedCreateFuelRequest = z.output<typeof createFuelSchema>;

export const updateFuelSchema = z.object({
  odometerKm: z.coerce
    .number({ invalid_type_error: "Enter a whole number for odometer" })
    .int("Odometer reading must be a whole number")
    .min(0, "Odometer reading cannot be negative")
    .optional(),
  filledAt: z.string().datetime().optional(),
  litres: positiveDecimalTwoDpSchema.optional(),
  pricePerLitre: positiveDecimalTwoDpSchema.optional(),
  totalAmount: positiveDecimalTwoDpSchema.optional(),
  tankType: tankTypeSchema.optional(),
  atReserve: z.boolean().optional(),
  kmOnReserve: z.coerce.number().int().min(0).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export type UpdateFuelRequest = z.input<typeof updateFuelSchema>;

export const voidFuelSchema = z.object({
  reason: z.string().trim().min(1, "Void reason is required").max(500),
});

export type VoidFuelRequest = z.input<typeof voidFuelSchema>;

export const listFuelQuerySchema = z.object({
  vehicleId: z.string().uuid().optional(),
  from: isoDateOnlySchema.optional(),
  to: isoDateOnlySchema.optional(),
  includeVoided: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListFuelQuery = z.input<typeof listFuelQuerySchema>;

export interface FuelRecordDto {
  id: string;
  vehicleId: string;
  expenseId: string;
  recordedById: string;
  filledAt: string;
  odometerKm: number;
  litres: string;
  pricePerLitre: string;
  totalAmount: string;
  tankType: z.infer<typeof tankTypeSchema>;
  atReserve: boolean;
  kmOnReserve: number | null;
  notes: string | null;
  voidedAt: string | null;
  voidedById: string | null;
  voidReason: string | null;
  createdAt: string;
  vehicle?: {
    id: string;
    registrationNo: string;
    name: string;
  };
  recordedBy?: {
    id: string;
    name: string;
    loginId: string;
  };
}
