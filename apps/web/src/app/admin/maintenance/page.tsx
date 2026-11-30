import { AdminShell } from "@/components/shells/admin-shell";

export default function AdminMaintenancePage() {
  return (
    <AdminShell title="Maintenance" activeNav="maintenance">
      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-3">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Maintenance log
        </h2>
        <p className="text-14 text-slate">
          Vehicle service records and handover checks will populate here in Phase 7.
        </p>
      </div>
    </AdminShell>
  );
}
