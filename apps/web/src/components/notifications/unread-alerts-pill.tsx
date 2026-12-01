"use client";

import * as React from "react";
import type { NotificationsListDto } from "@vkm/validators";

export function UnreadAlertsPill() {
  const [unreadCount, setUnreadCount] = React.useState<number>(0);

  React.useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch("/api/v1/notifications");
        if (!res.ok) return;
        const json = (await res.json()) as { data?: NotificationsListDto };
        if (active && json.data) {
          setUnreadCount(json.data.unreadCount);
        }
      } catch {
        // Ignore network errors in shell badge
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  if (unreadCount <= 0) return null;

  return (
    <span
      aria-label={`${unreadCount} unread alerts`}
      className="ml-auto inline-flex min-w-[20px] items-center justify-center rounded-full bg-milestone px-1.5 py-0.5 text-12 font-semibold tabular-nums text-ink"
    >
      {unreadCount}
    </span>
  );
}
