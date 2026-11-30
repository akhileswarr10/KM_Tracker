import type { Prisma, PrismaClient } from "@vkm/db";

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
