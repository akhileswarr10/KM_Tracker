import { AdminShell } from "@/components/shells/admin-shell";

export default function AdminTripsPage() {
  return (
    <AdminShell title="Trips" activeNav="trips">
      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-3">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Trip records
        </h2>
        <p className="text-14 text-slate">
          Trip history, review queue, and closure provenance will populate here in Phase 3 and 4.
        </p>
      </div>
    </AdminShell>
  );
}
