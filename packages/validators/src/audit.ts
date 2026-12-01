import { z } from "zod";

const yyyyMmDdSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

export const listAuditQuerySchema = z.object({
  actorId: z.string().uuid().optional(),
  entityType: z.string().trim().min(1).max(64).optional(),
  entityId: z.string().trim().min(1).max(128).optional(),
  action: z.string().trim().min(1).max(64).optional(),
  from: yyyyMmDdSchema.optional(),
  to: yyyyMmDdSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListAuditQueryInput = z.infer<typeof listAuditQuerySchema>;

export interface AuditLogEntryDto {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorLoginId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  requestId: string;
  createdAt: string;
}
