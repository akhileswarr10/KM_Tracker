import type { Prisma, PrismaClient } from "@vkm/db";
import { requireAdmin, type ServiceContext } from "./auth";
import { getConfig } from "./config";
import { parseDateRangeEndUtc, parseDateRangeStartUtc } from "./timezone";

export type AuditTx = Pick<PrismaClient, "auditLog"> | Pick<Prisma.TransactionClient, "auditLog">;

export interface AuditRecordInput {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  reason?: string;
  requestId: string;
}

/**
 * AU-2 / AU-4: Record an append-only audit row inside the caller's transaction.
 */
async function record(tx: AuditTx, input: AuditRecordInput): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      ...(input.before !== undefined ? { before: input.before } : {}),
      ...(input.after !== undefined ? { after: input.after } : {}),
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
      requestId: input.requestId,
    },
  });
}

export const audit = {
  record,
};

export interface ListAuditLogsInput {
  actorId?: string | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  action?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

export interface AuditLogEntry {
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

/**
 * AU-2: Paginated, filtered audit log viewer (Admin-only).
 */
export async function listAuditLogs(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: ListAuditLogsInput = {},
): Promise<{
  items: AuditLogEntry[];
  meta: { page: number; pageSize: number; total: number };
}> {
  requireAdmin(ctx);

  const page = input.page ?? 1;
  const pageSize = Math.min(input.pageSize ?? 25, 100);
  const timeZone = getConfig().APP_TIMEZONE;

  const where: Prisma.AuditLogWhereInput = {};
  if (input.actorId) {
    where.actorId = input.actorId;
  }
  if (input.entityType) {
    where.entityType = input.entityType;
  }
  if (input.entityId) {
    where.entityId = input.entityId;
  }
  if (input.action) {
    where.action = input.action;
  }
  if (input.from || input.to) {
    where.createdAt = {
      ...(input.from ? { gte: parseDateRangeStartUtc(input.from, timeZone) } : {}),
      ...(input.to ? { lte: parseDateRangeEndUtc(input.to, timeZone) } : {}),
    };
  }

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: {
        actor: {
          select: { id: true, name: true, loginId: true },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items: rows.map((r) => ({
      id: r.id,
      actorId: r.actorId,
      actorName: r.actor?.name ?? null,
      actorLoginId: r.actor?.loginId ?? null,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      before:
        r.before && typeof r.before === "object" && !Array.isArray(r.before)
          ? (r.before as Record<string, unknown>)
          : null,
      after:
        r.after && typeof r.after === "object" && !Array.isArray(r.after)
          ? (r.after as Record<string, unknown>)
          : null,
      reason: r.reason,
      requestId: r.requestId,
      createdAt: r.createdAt.toISOString(),
    })),
    meta: { page, pageSize, total },
  };
}
