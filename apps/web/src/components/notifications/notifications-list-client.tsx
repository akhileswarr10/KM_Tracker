"use client";

import * as React from "react";
import Link from "next/link";
import type { NotificationItemDto, NotificationsListDto } from "@vkm/validators";
import { Button } from "@/components/ui/button";
import { StatusTag } from "@/components/ui/status-tag";

function formatIstDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function getEntityHref(
  item: NotificationItemDto,
  role: "ADMIN" | "DRIVER",
): string | null {
  if (!item.entityId) return null;
  if (item.entityType === "Trip") {
    return role === "ADMIN"
      ? `/admin/trips/${item.entityId}`
      : `/driver/trips/${item.entityId}`;
  }
  if (item.entityType === "Vehicle" && role === "ADMIN") {
    return `/admin/vehicles/${item.entityId}`;
  }
  return null;
}

export function NotificationsListClient({ role }: { role: "ADMIN" | "DRIVER" }) {
  const [items, setItems] = React.useState<NotificationItemDto[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [markingId, setMarkingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/v1/notifications");
        const json = (await res.json()) as {
          data?: NotificationsListDto;
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !json.data) {
          setError(json.error?.message ?? "Could not load alerts.");
          return;
        }
        setItems(json.data.items);
        setUnreadCount(json.data.unreadCount);
      } catch {
        if (active) setError("Could not reach the server.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  async function handleMarkRead(id: string) {
    setMarkingId(id);
    try {
      const res = await fetch(`/api/v1/notifications/${id}/read`, {
        method: "POST",
      });
      const json = (await res.json()) as { data?: NotificationItemDto };
      if (res.ok && json.data) {
        const updated = json.data;
        setItems((prev) => prev.map((it) => (it.id === id ? updated : it)));
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
    } finally {
      setMarkingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="rounded-panel border border-brake bg-sheet p-4 text-14 text-brake">
          {error}
        </div>
      )}

      <section className="rounded-panel border border-rule bg-sheet">
        <div className="flex items-center justify-between gap-2 border-b border-rule px-5 py-3">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            Alerts and notifications
          </h2>
          <span className="text-13 tabular-nums text-slate">
            {unreadCount} unread
          </span>
        </div>

        {loading ? (
          <p className="p-5 text-14 text-slate">Loading alerts...</p>
        ) : items.length === 0 ? (
          <p className="p-5 text-14 text-slate">
            No alerts right now. Everything looks up to date.
          </p>
        ) : (
          <ul className="divide-y divide-rule">
            {items.map((item) => {
              const href = getEntityHref(item, role);
              const isUnread = item.readAt === null;
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isUnread && <StatusTag variant="unverified">Unread</StatusTag>}
                      <span className="text-15 font-semibold text-ink">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-14 text-slate">{item.body}</p>
                    <p className="text-13 tabular-nums text-slate">
                      {formatIstDateTime(item.createdAt)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {href && (
                      <Button asChild variant="secondary" size="sm">
                        <Link href={href}>Open</Link>
                      </Button>
                    )}
                    {isUnread && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={markingId === item.id}
                        onClick={() => void handleMarkRead(item.id)}
                      >
                        {markingId === item.id ? "Saving..." : "Mark read"}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
