import { AdminShell } from "@/components/shells/admin-shell";
import { VehiclesClient } from "./vehicles-client";

export default function AdminVehiclesPage() {
  return (
    <AdminShell title="Vehicles" activeNav="vehicles">
      <VehiclesClient />
    </AdminShell>
  );
}
