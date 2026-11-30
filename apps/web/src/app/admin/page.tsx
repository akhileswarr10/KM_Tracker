import { AdminShell } from "@/components/shells/admin-shell";

export default function AdminDashboardPage() {
  return (
    <AdminShell title="Fleet ledger" activeNav="dashboard">
      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-3">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          On the road now
        </h2>
        <p className="text-14 text-slate">
          Fleet overview and ledger summary will populate here in Phase 8.
        </p>
      </div>
    </AdminShell>
  );
}
