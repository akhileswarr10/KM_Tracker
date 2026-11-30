import { AdminShell } from "@/components/shells/admin-shell";
import { AdminHomeClient } from "./admin-home-client";

export default function AdminDashboardPage() {
  return (
    <AdminShell title="Fleet ledger" activeNav="dashboard">
      <AdminHomeClient />
    </AdminShell>
  );
}
