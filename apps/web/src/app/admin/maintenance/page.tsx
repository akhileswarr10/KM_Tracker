import { AdminShell } from "@/components/shells/admin-shell";
import { AdminMaintenanceClient } from "./admin-maintenance-client";

export default function AdminMaintenancePage() {
  return (
    <AdminShell title="Maintenance" activeNav="maintenance">
      <AdminMaintenanceClient />
    </AdminShell>
  );
}
