import { z } from "zod";
import { handoverConditionSchema } from "./trip";

export const fuelLevelSchema = z.enum(["EMPTY", "QUARTER", "HALF", "THREE_QUARTER", "FULL"]);
export const issueStatusSchema = z.enum(["OPEN", "ACKNOWLEDGED", "RESOLVED"]);

export const createHandoverSchema = z.object({
  vehicleId: z.string().uuid("Select a valid vehicle"),
  fromDriverId: z.string().uuid().nullable().optional(),
  toDriverId: z.string().uuid("Select the receiving driver"),
  odometerKm: z.coerce
    .number({ invalid_type_error: "Enter a whole number for odometer" })
    .int("Odometer reading must be a whole number")
    .min(0, "Odometer reading cannot be negative"),
  handoverAt: z.string().datetime().optional(),
  fuelLevel: fuelLevelSchema.optional(),
  condition: handoverConditionSchema,
  notes: z.string().trim().max(500).optional(),
  conditionPhotoId: z.string().uuid().optional(),
});

export type CreateHandoverRequest = z.input<typeof createHandoverSchema>;

export const listHandoversQuerySchema = z.object({
  vehicleId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const createIssueSchema = z.object({
  vehicleId: z.string().uuid("Select a valid vehicle"),
  title: z.string().trim().min(1, "Enter a short title").max(150),
  description: z.string().trim().min(1, "Describe the issue").max(1000),
  photoAttachmentId: z.string().uuid().optional(),
});

export type CreateIssueRequest = z.input<typeof createIssueSchema>;

export const updateIssueStatusSchema = z.object({
  status: issueStatusSchema,
});

export type UpdateIssueStatusRequest = z.input<typeof updateIssueStatusSchema>;

export const listIssuesQuerySchema = z.object({
  vehicleId: z.string().uuid().optional(),
  status: issueStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export interface HandoverRecordDto {
  id: string;
  vehicleId: string;
  fromDriverId: string | null;
  toDriverId: string;
  closedTripId: string | null;
  openedTripId: string | null;
  handoverAt: string;
  odometerKm: number;
  fuelLevel: z.infer<typeof fuelLevelSchema> | null;
  condition: z.infer<typeof handoverConditionSchema>;
  notes: string | null;
  createdAt: string;
  vehicle?: { id: string; registrationNo: string; name: string };
  fromDriver?: { id: string; name: string; loginId: string } | null;
  toDriver?: { id: string; name: string; loginId: string };
  attachments?: Array<{ id: string; kind: string; mime: string }>;
}

export interface VehicleIssueDto {
  id: string;
  vehicleId: string;
  reportedById: string;
  title: string;
  description: string;
  status: z.infer<typeof issueStatusSchema>;
  resolvedById: string | null;
  resolvedAt: string | null;
  createdAt: string;
  vehicle?: { id: string; registrationNo: string; name: string };
  reportedBy?: { id: string; name: string; loginId: string };
  resolvedBy?: { id: string; name: string; loginId: string } | null;
  attachments?: Array<{ id: string; kind: string; mime: string }>;
}
