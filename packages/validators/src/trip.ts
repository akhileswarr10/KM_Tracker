import { z } from "zod";

export const tripStatusSchema = z.enum(["ACTIVE", "CLOSED"]);
export const closureTypeSchema = z.enum([
  "DRIVER_LIVE",
  "DRIVER_LATE",
  "DRIVER_UNKNOWN",
  "ADMIN",
  "NEXT_DRIVER",
]);
export const endKmSourceSchema = z.enum([
  "DRIVER_LIVE",
  "DRIVER_LATE",
  "UNKNOWN",
  "ADMIN_ESTIMATE",
  "ADMIN_CONFIRMED",
  "NEXT_TRIP_START",
]);
export const reviewStatusSchema = z.enum(["NONE", "PENDING", "RESOLVED"]);
export const reviewReasonSchema = z.enum([
  "LATE_CLOSURE",
  "UNKNOWN_END",
  "NEXT_DRIVER_CLOSURE",
  "LARGE_DISTANCE",
  "ZERO_DISTANCE",
]);

export const handoverConditionSchema = z.enum(["GOOD", "MINOR_ISSUES", "NEEDS_ATTENTION"]);

export const startTripSchema = z.object({
  vehicleId: z.string().uuid("Select a valid vehicle"),
  startKm: z.coerce
    .number({ invalid_type_error: "Enter a whole number for odometer" })
    .int("Odometer reading must be a whole number")
    .min(0, "Odometer reading cannot be negative"),
  destination: z
    .string()
    .trim()
    .max(200, "Destination must be 200 characters or fewer")
    .optional(),
  odometerPhotoId: z.string().uuid().optional(),
  confirmCloseOpenTripId: z.string().uuid().optional(),
  handoverCondition: handoverConditionSchema.optional(),
  handoverNotes: z.string().trim().max(500, "Notes must be 500 characters or fewer").optional(),
});

export type StartTripRequest = z.input<typeof startTripSchema>;
export type ParsedStartTripRequest = z.output<typeof startTripSchema>;

export const endTripSchema = z.object({
  endKm: z.coerce
    .number({ invalid_type_error: "Enter a whole number for odometer" })
    .int("Odometer reading must be a whole number")
    .min(0, "Odometer reading cannot be negative"),
  odometerPhotoId: z.string().uuid().optional(),
});

export type EndTripRequest = z.input<typeof endTripSchema>;
export type ParsedEndTripRequest = z.output<typeof endTripSchema>;

export const resolveReviewSchema = z.object({
  endKm: z.coerce
    .number({ invalid_type_error: "Enter a whole number for odometer" })
    .int("Odometer reading must be a whole number")
    .min(0, "Odometer reading cannot be negative")
    .nullable()
    .optional(),
  note: z.string().trim().min(1, "Enter a review note"),
  overrideBound: z.boolean().optional(),
  acknowledgeUnresolved: z.boolean().optional(),
});

export type ResolveReviewRequest = z.input<typeof resolveReviewSchema>;
export type ParsedResolveReviewRequest = z.output<typeof resolveReviewSchema>;

export const correctTripSchema = z.object({
  startKm: z.coerce.number().int().min(0).optional(),
  endKm: z.coerce.number().int().min(0).nullable().optional(),
  destination: z.string().trim().max(200).nullable().optional(),
  reason: z.string().trim().min(1, "Enter a reason for this correction"),
});

export type CorrectTripRequest = z.input<typeof correctTripSchema>;

export const voidTripSchema = z.object({
  reason: z.string().trim().min(1, "Enter a reason for voiding this trip"),
});

export type VoidTripRequest = z.input<typeof voidTripSchema>;

export const bulkConfirmReviewsSchema = z.object({
  tripIds: z.array(z.string().uuid()).min(1).optional(),
  note: z.string().trim().min(1).default("Bulk confirmed within upper bound"),
});

export type BulkConfirmReviewsRequest = z.input<typeof bulkConfirmReviewsSchema>;

const dateOrDatetimeSchema = z.union([
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format"),
  z.string().datetime(),
]);

export const listTripsQuerySchema = z.object({
  vehicleId: z.string().uuid().optional(),
  driverId: z.string().uuid().optional(),
  from: dateOrDatetimeSchema.optional(),
  to: dateOrDatetimeSchema.optional(),
  status: tripStatusSchema.optional(),
  reviewStatus: reviewStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sort: z
    .enum(["startedAt_desc", "startedAt_asc", "distanceKm_desc", "distanceKm_asc"])
    .default("startedAt_desc"),
});

export type ListTripsQuery = z.output<typeof listTripsQuerySchema>;

export const activeTripSummarySchema = z.object({
  tripId: z.string(),
  driverId: z.string(),
  driverName: z.string(),
  startKm: z.number().int(),
  startedAt: z.string().datetime(),
});

export const tripDtoSchema = z.object({
  id: z.string(),
  vehicleId: z.string(),
  driverId: z.string(),
  startKm: z.number().int(),
  endKm: z.number().int().nullable(),
  distanceKm: z.number().int().nullable(),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime().nullable(),
  status: tripStatusSchema,
  closureType: closureTypeSchema.nullable(),
  closedById: z.string().nullable(),
  closureReason: z.string().nullable(),
  endKmSource: endKmSourceSchema.nullable(),
  isVerified: z.boolean(),
  endKmUpperBound: z.number().int().nullable(),
  reviewStatus: reviewStatusSchema,
  reviewReason: reviewReasonSchema.nullable(),
  reviewNote: z.string().nullable(),
  reviewedById: z.string().nullable(),
  reviewedAt: z.string().datetime().nullable(),
  destination: z.string().nullable(),
  createdAt: z.string().datetime(),
  vehicle: z
    .object({
      id: z.string(),
      registrationNo: z.string(),
      name: z.string(),
      currentOdometer: z.number().int(),
    })
    .optional(),
  driver: z
    .object({
      id: z.string(),
      name: z.string(),
      loginId: z.string(),
    })
    .optional(),
});

export type TripDto = z.infer<typeof tripDtoSchema>;

export const paginationMetaSchema = z.object({
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

export const tripResponseSchema = z.object({
  data: tripDtoSchema,
});

export const activeTripResponseSchema = z.object({
  data: tripDtoSchema.nullable(),
});

export const tripListResponseSchema = z.object({
  data: z.array(tripDtoSchema),
  meta: paginationMetaSchema,
});

export const availableVehicleDtoSchema = z.object({
  id: z.string(),
  registrationNo: z.string(),
  name: z.string(),
  brand: z.string(),
  model: z.string(),
  type: z.string(),
  fuelType: z.string(),
  currentOdometer: z.number().int(),
  requireOdometerPhoto: z.boolean(),
  inUse: z.boolean(),
  activeTripSummary: activeTripSummarySchema.nullable(),
  openTrip: activeTripSummarySchema.nullable(),
});

export type AvailableVehicleDto = z.infer<typeof availableVehicleDtoSchema>;

export const adminCloseTripSchema = z.object({
  endKm: z.number().int().min(0),
  kind: z.enum(["ESTIMATE", "CONFIRMED"]),
  reason: z.string().trim().min(1, "Reason is required").max(500),
  overrideBound: z.boolean().optional(),
});

export type AdminCloseTripSchemaInput = z.infer<typeof adminCloseTripSchema>;
