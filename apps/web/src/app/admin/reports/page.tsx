import { AdminShell } from "@/components/shells/admin-shell";
import { AdminReportsClient } from "./admin-reports-client";

export default function AdminReportsPage() {
  return (
    <AdminShell title="Reports" activeNav="reports">
      <AdminReportsClient />
    </AdminShell>
  );
}
