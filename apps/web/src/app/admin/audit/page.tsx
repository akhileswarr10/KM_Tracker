import { AdminShell } from "@/components/shells/admin-shell";

export default function AdminAuditPage() {
  return (
    <AdminShell title="Audit log" activeNav="audit">
      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-3">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Append-only audit trail
        </h2>
        <p className="text-14 text-slate">
          Immutable audit log viewer will populate here in Phase 8.4.
        </p>
      </div>
    </AdminShell>
  );
}
