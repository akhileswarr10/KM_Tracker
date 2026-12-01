import { DriverShell } from "@/components/shells/driver-shell";
import { TripDetailView } from "@/components/trips/trip-detail-view";

export default async function DriverTripDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <DriverShell title="Trip detail" activeNav="trips">
      <TripDetailView tripId={id} backHref="/driver/trips" />
    </DriverShell>
  );
}
