import type { PrismaClient } from "@vkm/db";
import type { ServiceContext } from "../auth";
import { AppError } from "../errors";

export interface NotificationItemDto {
  id: string;
  type: string;
  dedupeKey: string;
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationsListResult {
  unreadCount: number;
  items: NotificationItemDto[];
}

export async function listNotifications(
  prisma: PrismaClient,
  ctx: ServiceContext,
): Promise<NotificationsListResult> {
  const [unreadCount, rows] = await Promise.all([
    prisma.notification.count({
      where: { userId: ctx.user.id, readAt: null },
    }),
    prisma.notification.findMany({
      where: { userId: ctx.user.id },
      orderBy: [{ readAt: "asc" }, { createdAt: "desc" }],
      take: 50,
    }),
  ]);

  return {
    unreadCount,
    items: rows.map((n) => ({
      id: n.id,
      type: n.type,
      dedupeKey: n.dedupeKey,
      title: n.title,
      body: n.body,
      entityType: n.entityType,
      entityId: n.entityId,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      createdAt: n.createdAt.toISOString(),
    })),
  };
}

export async function markNotificationRead(
  prisma: PrismaClient,
  ctx: ServiceContext,
  notificationId: string,
): Promise<NotificationItemDto> {
  const existing = await prisma.notification.findFirst({
    where: { id: notificationId, userId: ctx.user.id },
  });
  if (!existing) {
    throw new AppError("NOT_FOUND", "Notification not found");
  }

  const updated = existing.readAt
    ? existing
    : await prisma.notification.update({
        where: { id: existing.id },
        data: { readAt: new Date() },
      });

  return {
    id: updated.id,
    type: updated.type,
    dedupeKey: updated.dedupeKey,
    title: updated.title,
    body: updated.body,
    entityType: updated.entityType,
    entityId: updated.entityId,
    readAt: updated.readAt ? updated.readAt.toISOString() : null,
    createdAt: updated.createdAt.toISOString(),
  };
}
