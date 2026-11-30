import { AdminShell } from "@/components/shells/admin-shell";

export default function AdminVehiclesPage() {
  return (
    <AdminShell title="Vehicles" activeNav="vehicles">
      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-3">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Vehicle directory
        </h2>
        <p className="text-14 text-slate">
          Vehicle management and odometer timelines will populate here in Phase 2.1.
        </p>
      </div>
    </AdminShell>
  );
}
