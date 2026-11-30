import { AdminShell } from "@/components/shells/admin-shell";
import { DriversClient } from "./drivers-client";

export default function AdminDriversPage() {
  return (
    <AdminShell title="Drivers and admins" activeNav="drivers">
      <DriversClient />
    </AdminShell>
  );
}
