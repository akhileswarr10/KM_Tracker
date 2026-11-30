import { AdminShell } from "@/components/shells/admin-shell";
import { AdminTripsClient } from "./admin-trips-client";

export default function AdminTripsPage() {
  return (
    <AdminShell title="Trip review queue" activeNav="trips">
      <AdminTripsClient />
    </AdminShell>
  );
}
