import { type IssueStatus, type Prisma, type PrismaClient } from "@vkm/db";
import { linkPendingAttachmentInTx } from "../attachments";
import { audit } from "../audit";
import { requireAdmin, requireAuth, type ServiceContext } from "../auth";
import { AppError } from "../errors";

const ISSUE_INCLUDE = {
  vehicle: {
    select: { id: true, registrationNo: true, name: true },
  },
  reportedBy: {
    select: { id: true, name: true, loginId: true },
  },
  resolvedBy: {
    select: { id: true, name: true, loginId: true },
  },
  attachments: {
    select: { id: true, kind: true, mime: true },
  },
} as const;

export type IssueWithRelations = Prisma.VehicleIssueGetPayload<{
  include: typeof ISSUE_INCLUDE;
}>;

export interface SerializedVehicleIssue {
  id: string;
  vehicleId: string;
  reportedById: string;
  title: string;
  description: string;
  status: IssueStatus;
  resolvedById: string | null;
  resolvedAt: string | null;
  createdAt: string;
  vehicle: { id: string; registrationNo: string; name: string };
  reportedBy: { id: string; name: string; loginId: string };
  resolvedBy: { id: string; name: string; loginId: string } | null;
  attachments: Array<{ id: string; kind: string; mime: string }>;
}

export interface CreateIssueInput {
  vehicleId: string;
  title: string;
  description: string;
  photoAttachmentId?: string | undefined;
}

export interface UpdateIssueStatusInput {
  status: IssueStatus;
}

export interface ListIssuesInput {
  vehicleId?: string | undefined;
  status?: IssueStatus | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

function serializeIssue(issue: IssueWithRelations): SerializedVehicleIssue {
  return {
    id: issue.id,
    vehicleId: issue.vehicleId,
    reportedById: issue.reportedById,
    title: issue.title,
    description: issue.description,
    status: issue.status,
    resolvedById: issue.resolvedById,
    resolvedAt: issue.resolvedAt ? issue.resolvedAt.toISOString() : null,
    createdAt: issue.createdAt.toISOString(),
    vehicle: issue.vehicle,
    reportedBy: issue.reportedBy,
    resolvedBy: issue.resolvedBy,
    attachments: issue.attachments,
  };
}

/**
 * HO-2 / AU-1 / AU-4: Report a VehicleIssue (any signed-in user).
 */
export async function reportVehicleIssue(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: CreateIssueInput,
): Promise<SerializedVehicleIssue> {
  const actor = requireAuth(ctx.user);

  return prisma.$transaction(async (tx) => {
    const vehicle = await tx.vehicle.findUnique({
      where: { id: input.vehicleId },
      select: { id: true },
    });
    if (!vehicle) {
      throw new AppError("NOT_FOUND", "Vehicle not found");
    }

    const created = await tx.vehicleIssue.create({
      data: {
        vehicleId: vehicle.id,
        reportedById: actor.id,
        title: input.title.trim(),
        description: input.description.trim(),
        status: "OPEN",
      },
      include: ISSUE_INCLUDE,
    });

    if (input.photoAttachmentId) {
      await linkPendingAttachmentInTx(
        tx,
        { id: actor.id, role: actor.role },
        input.photoAttachmentId,
        { parentType: "issue", parentId: created.id },
      );
    }

    await audit.record(tx, {
      actorId: actor.id,
      action: "ISSUE_REPORTED",
      entityType: "VehicleIssue",
      entityId: created.id,
      after: {
        id: created.id,
        vehicleId: created.vehicleId,
        title: created.title,
        status: created.status,
      },
      requestId: ctx.requestId,
    });

      const refreshed = await tx.vehicleIssue.findUniqueOrThrow({
        where: { id: created.id },
        include: ISSUE_INCLUDE,
      });
      return serializeIssue(refreshed);
    },
    { maxWait: 15_000, timeout: 30_000 },
  );
}

/**
 * HO-2 / AU-1 / AU-4: Update issue status (Admin only: OPEN, ACKNOWLEDGED, RESOLVED).
 */
export async function updateIssueStatus(
  prisma: PrismaClient,
  ctx: ServiceContext,
  issueId: string,
  input: UpdateIssueStatusInput,
): Promise<SerializedVehicleIssue> {
  const admin = requireAdmin(ctx);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.vehicleIssue.findUnique({
      where: { id: issueId },
    });
    if (!existing) {
      throw new AppError("NOT_FOUND", "Vehicle issue not found");
    }

    const isResolved = input.status === "RESOLVED";
    const updated = await tx.vehicleIssue.update({
      where: { id: issueId },
      data: {
        status: input.status,
        resolvedById: isResolved ? admin.id : null,
        resolvedAt: isResolved ? new Date() : null,
      },
      include: ISSUE_INCLUDE,
    });

    await audit.record(tx, {
      actorId: admin.id,
      action: "ISSUE_STATUS_CHANGED",
      entityType: "VehicleIssue",
      entityId: updated.id,
      before: { status: existing.status },
      after: { status: updated.status },
      requestId: ctx.requestId,
    });

    return serializeIssue(updated);
  });
}

/**
 * HO-2: List VehicleIssues. Drivers see only their own reported issues; admins see all.
 */
export async function listVehicleIssues(
  prisma: PrismaClient,
  ctx: ServiceContext,
  input: ListIssuesInput = {},
): Promise<{
  items: SerializedVehicleIssue[];
  meta: { page: number; pageSize: number; total: number };
}> {
  const actor = requireAuth(ctx.user);
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 25;

  const where: Prisma.VehicleIssueWhereInput = {
    ...(actor.role === "DRIVER" ? { reportedById: actor.id } : {}),
    ...(input.vehicleId ? { vehicleId: input.vehicleId } : {}),
    ...(input.status ? { status: input.status } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.vehicleIssue.findMany({
      where,
      include: ISSUE_INCLUDE,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.vehicleIssue.count({ where }),
  ]);

  return {
    items: rows.map(serializeIssue),
    meta: { page, pageSize, total },
  };
}
