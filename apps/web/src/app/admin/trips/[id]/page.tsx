import { AdminShell } from "@/components/shells/admin-shell";
import { TripDetailView } from "@/components/trips/trip-detail-view";

export default async function AdminTripDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <AdminShell title="Trip detail" activeNav="trips">
      <TripDetailView tripId={id} backHref="/admin/trips" />
    </AdminShell>
  );
}
