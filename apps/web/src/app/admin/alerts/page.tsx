import { AdminShell } from "@/components/shells/admin-shell";
import { NotificationsListClient } from "@/components/notifications/notifications-list-client";

export default function AdminAlertsPage() {
  return (
    <AdminShell title="Alerts" activeNav="alerts">
      <NotificationsListClient role="ADMIN" />
    </AdminShell>
  );
}
