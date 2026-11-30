import { randomUUID } from "node:crypto";
import {
  type Attachment,
  type AttachmentKind,
  type Prisma,
  type PrismaClient,
} from "@vkm/db";
import { requireAuth, type ServiceContext } from "../auth";
import { AppError } from "../errors";
import { getStorageProvider, type StorageProvider } from "../storage";

const PENDING_ATTACHMENT_ROUTE = "__pending_attachment__";
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const ALLOWED_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/pdf",
]);

export type AttachmentParentType = "trip" | "expense" | "maintenance" | "handover" | "issue";

export interface RequestUploadUrlInput {
  kind: AttachmentKind;
  mime: string;
  sizeBytes: number;
}

export interface ConfirmAttachmentInput {
  parentType: AttachmentParentType;
  parentId: string;
}

export interface SerializedAttachment {
  id: string;
  kind: AttachmentKind;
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

interface PendingAttachmentMetadata {
  attachmentId: string;
  kind: AttachmentKind;
  storageKey: string;
  mime: string;
  sizeBytes: number;
  uploadedById: string;
}

function extensionForMime(mime: string): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/heic":
      return "heic";
    case "application/pdf":
      return "pdf";
    default:
      return "bin";
  }
}

function serializeAttachment(att: Attachment): SerializedAttachment {
  return {
    id: att.id,
    kind: att.kind,
    mime: att.mime,
    sizeBytes: att.sizeBytes,
    uploadedById: att.uploadedById,
    tripId: att.tripId,
    expenseId: att.expenseId,
    maintenanceId: att.maintenanceId,
    handoverId: att.handoverId,
    issueId: att.issueId,
    createdAt: att.createdAt.toISOString(),
  };
}

/**
 * Issue a presigned PUT upload URL and stage pending attachment metadata.
 */
export async function requestAttachmentUploadUrl(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: RequestUploadUrlInput,
  storage: StorageProvider = getStorageProvider(),
): Promise<{
  attachmentId: string;
  storageKey: string;
  uploadUrl: string;
  expiresAt: string;
}> {
  const actor = requireAuth(ctx.user);

  if (!ALLOWED_MIMES.has(input.mime)) {
    throw new AppError(
      "VALIDATION_FAILED",
      "Only JPEG, PNG, WebP, HEIC images and PDF files are allowed",
    );
  }
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > MAX_ATTACHMENT_BYTES) {
    throw new AppError("VALIDATION_FAILED", "File must be 8 MB or smaller");
  }

  const attachmentId = randomUUID();
  const ext = extensionForMime(input.mime);
  const storageKey = `attachments/${actor.id}/${attachmentId}.${ext}`;

  const metadata: PendingAttachmentMetadata = {
    attachmentId,
    kind: input.kind,
    storageKey,
    mime: input.mime,
    sizeBytes: input.sizeBytes,
    uploadedById: actor.id,
  };

  await prisma.idempotencyKey.create({
    data: {
      userId: actor.id,
      key: attachmentId,
      route: PENDING_ATTACHMENT_ROUTE,
      requestHash: storageKey,
      responseStatus: 201,
      responseBody: metadata as unknown as Prisma.InputJsonValue,
    },
  });

  const presigned = await storage.createUploadUrl({
    storageKey,
    mime: input.mime,
    sizeBytes: input.sizeBytes,
  });

  return {
    attachmentId,
    storageKey,
    uploadUrl: presigned.url,
    expiresAt: presigned.expiresAt.toISOString(),
  };
}

/**
 * Link a pending uploaded attachment to exactly one parent inside an existing transaction.
 */
export async function linkPendingAttachmentInTx(
  tx: Prisma.TransactionClient,
  actor: { id: string; role: "ADMIN" | "DRIVER" },
  attachmentId: string,
  parent: ConfirmAttachmentInput,
): Promise<Attachment> {
  const pending = await tx.idempotencyKey.findFirst({
    where: {
      key: attachmentId,
      route: PENDING_ATTACHMENT_ROUTE,
    },
  });

  if (!pending) {
    throw new AppError("NOT_FOUND", "Pending upload not found or already confirmed");
  }

  const meta = pending.responseBody as unknown as PendingAttachmentMetadata;
  if (actor.role !== "ADMIN" && meta.uploadedById !== actor.id) {
    throw new AppError("FORBIDDEN", "You can only confirm your own uploaded files");
  }

  // Verify parent exists and caller has permission to attach to it
  if (parent.parentType === "trip") {
    const trip = await tx.trip.findUnique({
      where: { id: parent.parentId },
      select: { id: true, driverId: true },
    });
    if (!trip) throw new AppError("NOT_FOUND", "Trip not found");
    if (actor.role !== "ADMIN" && trip.driverId !== actor.id) {
      throw new AppError("FORBIDDEN", "You can only attach photos to your own trips");
    }
  } else if (parent.parentType === "expense") {
    const expense = await tx.expense.findUnique({
      where: { id: parent.parentId },
      select: { id: true, addedById: true },
    });
    if (!expense) throw new AppError("NOT_FOUND", "Expense not found");
    if (actor.role !== "ADMIN" && expense.addedById !== actor.id) {
      throw new AppError("FORBIDDEN", "You can only attach receipts to your own expenses");
    }
  } else if (parent.parentType === "handover") {
    const handover = await tx.handoverRecord.findUnique({
      where: { id: parent.parentId },
      select: { id: true, fromDriverId: true, toDriverId: true },
    });
    if (!handover) throw new AppError("NOT_FOUND", "Handover record not found");
    if (
      actor.role !== "ADMIN" &&
      handover.fromDriverId !== actor.id &&
      handover.toDriverId !== actor.id
    ) {
      throw new AppError("FORBIDDEN", "You can only attach photos to your own handover");
    }
  } else if (parent.parentType === "issue") {
    const issue = await tx.vehicleIssue.findUnique({
      where: { id: parent.parentId },
      select: { id: true, reportedById: true },
    });
    if (!issue) throw new AppError("NOT_FOUND", "Vehicle issue not found");
    if (actor.role !== "ADMIN" && issue.reportedById !== actor.id) {
      throw new AppError("FORBIDDEN", "You can only attach photos to your own issues");
    }
  } else if (parent.parentType === "maintenance") {
    const maint = await tx.maintenanceRecord.findUnique({
      where: { id: parent.parentId },
      select: { id: true },
    });
    if (!maint) throw new AppError("NOT_FOUND", "Maintenance record not found");
    if (actor.role !== "ADMIN") {
      throw new AppError("FORBIDDEN", "Only admins can attach maintenance documents");
    }
  }

  const created = await tx.attachment.create({
    data: {
      id: meta.attachmentId,
      kind: meta.kind,
      storageKey: meta.storageKey,
      mime: meta.mime,
      sizeBytes: meta.sizeBytes,
      uploadedById: meta.uploadedById,
      ...(parent.parentType === "trip" ? { tripId: parent.parentId } : {}),
      ...(parent.parentType === "expense" ? { expenseId: parent.parentId } : {}),
      ...(parent.parentType === "maintenance" ? { maintenanceId: parent.parentId } : {}),
      ...(parent.parentType === "handover" ? { handoverId: parent.parentId } : {}),
      ...(parent.parentType === "issue" ? { issueId: parent.parentId } : {}),
    },
  });

  await tx.idempotencyKey.delete({ where: { id: pending.id } });

  return created;
}

/**
 * Confirm an uploaded attachment and link it to its single parent record.
 */
export async function confirmAttachment(
  prisma: PrismaClient,
  ctx: ServiceContext,
  attachmentId: string,
  input: ConfirmAttachmentInput,
): Promise<SerializedAttachment> {
  const actor = requireAuth(ctx.user);

  return prisma.$transaction(async (tx) => {
    const linked = await linkPendingAttachmentInTx(tx, actor, attachmentId, input);
    return serializeAttachment(linked);
  });
}

/**
 * Generate a short-lived download URL after verifying permission on the attachment.
 * Drivers can only read their own attachments; admins can read any.
 */
export async function getAttachmentDownloadUrl(
  prisma: PrismaClient,
  ctx: ServiceContext,
  attachmentId: string,
  storage: StorageProvider = getStorageProvider(),
): Promise<{ attachmentId: string; url: string; expiresAt: string }> {
  const actor = requireAuth(ctx.user);

  const att = await prisma.attachment.findUnique({
    where: { id: attachmentId },
    include: {
      trip: { select: { driverId: true } },
      expense: { select: { addedById: true } },
      handover: { select: { fromDriverId: true, toDriverId: true } },
      issue: { select: { reportedById: true } },
    },
  });

  if (!att) {
    throw new AppError("NOT_FOUND", "Attachment not found");
  }

  if (actor.role !== "ADMIN") {
    const isOwner =
      att.uploadedById === actor.id ||
      att.trip?.driverId === actor.id ||
      att.expense?.addedById === actor.id ||
      att.handover?.fromDriverId === actor.id ||
      att.handover?.toDriverId === actor.id ||
      att.issue?.reportedById === actor.id;

    if (!isOwner) {
      throw new AppError("FORBIDDEN", "You do not have permission to view this attachment");
    }
  }

  const presigned = await storage.createDownloadUrl(att.storageKey);
  return {
    attachmentId: att.id,
    url: presigned.url,
    expiresAt: presigned.expiresAt.toISOString(),
  };
}
