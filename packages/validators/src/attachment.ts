import { z } from "zod";

export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

export const ALLOWED_ATTACHMENT_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/pdf",
] as const;

export const attachmentKindSchema = z.enum([
  "ODOMETER_START",
  "ODOMETER_END",
  "RECEIPT",
  "CONDITION",
  "OTHER",
]);

export const attachmentMimeSchema = z.enum(ALLOWED_ATTACHMENT_MIMES, {
  errorMap: () => ({
    message: "Only JPEG, PNG, WebP, HEIC images and PDF files are allowed",
  }),
});

export const attachmentParentTypeSchema = z.enum([
  "trip",
  "expense",
  "maintenance",
  "handover",
  "issue",
]);

export const requestUploadUrlSchema = z.object({
  kind: attachmentKindSchema,
  mime: attachmentMimeSchema,
  sizeBytes: z.coerce
    .number({ invalid_type_error: "File size is required" })
    .int()
    .min(1, "File cannot be empty")
    .max(MAX_ATTACHMENT_BYTES, "File must be 8 MB or smaller"),
});

export type RequestUploadUrlRequest = z.input<typeof requestUploadUrlSchema>;

export const confirmAttachmentSchema = z.object({
  parentType: attachmentParentTypeSchema,
  parentId: z.string().uuid("Select a valid parent record"),
});

export type ConfirmAttachmentRequest = z.input<typeof confirmAttachmentSchema>;

export interface AttachmentDto {
  id: string;
  kind: z.infer<typeof attachmentKindSchema>;
  mime: string;
  sizeBytes: number;
  uploadedById: string;
  tripId: string | null;
  expenseId: string | null;
  maintenanceId: string | null;
  handoverId: string | null;
  issueId: string | null;
  createdAt: string;
}

export interface UploadUrlDto {
  attachmentId: string;
  storageKey: string;
  uploadUrl: string;
  expiresAt: string;
}

export interface DownloadUrlDto {
  attachmentId: string;
  url: string;
  expiresAt: string;
}
