import { AdminShell } from "@/components/shells/admin-shell";

export default function AdminDriversPage() {
  return (
    <AdminShell title="Drivers" activeNav="drivers">
      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-3">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Driver roster
        </h2>
        <p className="text-14 text-slate">
          Driver management and account actions will populate here in Phase 2.2.
        </p>
      </div>
    </AdminShell>
  );
}
