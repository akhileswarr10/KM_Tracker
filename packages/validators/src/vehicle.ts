import { z } from "zod";

/**
 * Normalise a vehicle registration number: uppercase with all whitespace removed.
 */
export function normalizeRegistrationNo(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export const mileageMethodSchema = z.enum(["FULL_TO_FULL", "RESERVE_TO_RESERVE", "AUTO"]);
export const vehicleStatusSchema = z.enum(["ACTIVE", "INACTIVE"]);

const optionalDateString = z
  .union([z.string(), z.date(), z.null(), z.undefined()])
  .transform((val): Date | null | undefined => {
    if (val === undefined) {
      return undefined;
    }
    if (val === null) {
      return null;
    }
    if (val instanceof Date) {
      return Number.isNaN(val.getTime()) ? null : val;
    }
    const trimmed = val.trim();
    if (trimmed === "") {
      return null;
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return null;
    }
    return parsed;
  });

export const createVehicleSchema = z.object({
  registrationNo: z
    .string()
    .trim()
    .min(1, "Enter the registration number")
    .transform(normalizeRegistrationNo),
  name: z.string().trim().min(1, "Enter a vehicle name"),
  brand: z.string().trim().min(1, "Enter the brand"),
  model: z.string().trim().min(1, "Enter the model"),
  type: z.string().trim().min(1, "Enter the vehicle type"),
  fuelType: z.string().trim().min(1, "Enter the fuel type"),
  initialOdometer: z.coerce
    .number({ invalid_type_error: "Enter a whole number for odometer" })
    .int("Odometer reading must be a whole number")
    .min(0, "Odometer reading cannot be negative"),
  insuranceExpiry: optionalDateString,
  pucExpiry: optionalDateString,
  mileageMethod: mileageMethodSchema.default("AUTO"),
  requireOdometerPhoto: z.boolean().default(false),
});

export type CreateVehicleInput = z.input<typeof createVehicleSchema>;
export type ParsedCreateVehicleInput = z.output<typeof createVehicleSchema>;

export const updateVehicleSchema = z.object({
  registrationNo: z
    .string()
    .trim()
    .min(1, "Enter the registration number")
    .transform(normalizeRegistrationNo)
    .optional(),
  name: z.string().trim().min(1, "Enter a vehicle name").optional(),
  brand: z.string().trim().min(1, "Enter the brand").optional(),
  model: z.string().trim().min(1, "Enter the model").optional(),
  type: z.string().trim().min(1, "Enter the vehicle type").optional(),
  fuelType: z.string().trim().min(1, "Enter the fuel type").optional(),
  insuranceExpiry: optionalDateString,
  pucExpiry: optionalDateString,
  mileageMethod: mileageMethodSchema.optional(),
  requireOdometerPhoto: z.boolean().optional(),
});

export type UpdateVehicleInput = z.input<typeof updateVehicleSchema>;
export type ParsedUpdateVehicleInput = z.output<typeof updateVehicleSchema>;

export const listVehiclesQuerySchema = z.object({
  status: vehicleStatusSchema.optional(),
  q: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z
    .enum(["name", "registrationNo", "currentOdometer", "insuranceExpiry", "pucExpiry", "createdAt"])
    .default("createdAt"),
  sortDir: z.enum(["asc", "desc"]).default("desc"),
});

export type ListVehiclesQuery = z.output<typeof listVehiclesQuerySchema>;

export const correctVehicleOdometerSchema = z.object({
  odometerKm: z.number().int().min(0),
  reason: z.string().trim().min(1, "Reason is required").max(500),
});

export type CorrectVehicleOdometerInput = z.infer<typeof correctVehicleOdometerSchema>;
