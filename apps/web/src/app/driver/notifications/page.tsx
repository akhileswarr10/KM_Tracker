import { DriverShell } from "@/components/shells/driver-shell";
import { NotificationsListClient } from "@/components/notifications/notifications-list-client";

export default function DriverNotificationsPage() {
  return (
    <DriverShell title="Alerts" activeNav="trips">
      <NotificationsListClient role="DRIVER" />
    </DriverShell>
  );
}
