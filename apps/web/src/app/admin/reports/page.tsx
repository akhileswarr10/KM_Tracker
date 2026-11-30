import { AdminShell } from "@/components/shells/admin-shell";

export default function AdminReportsPage() {
  return (
    <AdminShell title="Reports" activeNav="reports">
      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-3">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Fleet & mileage reports
        </h2>
        <p className="text-14 text-slate">
          Vehicle reports, driver summaries, and exports will populate here in Phase 6.
        </p>
      </div>
    </AdminShell>
  );
}
