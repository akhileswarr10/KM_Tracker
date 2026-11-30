import { AdminShell } from "@/components/shells/admin-shell";

export default function AdminAlertsPage() {
  return (
    <AdminShell title="Alerts" activeNav="alerts">
      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-3">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Fleet alerts
        </h2>
        <p className="text-14 text-slate">
          Insurance expiry, PUC expiry, service due, and stale trip alerts will populate here in Phase 8.
        </p>
      </div>
    </AdminShell>
  );
}
