import { AdminShell } from "@/components/shells/admin-shell";
import { VehicleDetailClient } from "./vehicle-detail-client";

export default async function AdminVehicleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AdminShell title="Vehicle record" activeNav="vehicles">
      <VehicleDetailClient vehicleId={id} />
    </AdminShell>
  );
}
