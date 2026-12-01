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

export interface NotificationsListDto {
  unreadCount: number;
  items: NotificationItemDto[];
}
