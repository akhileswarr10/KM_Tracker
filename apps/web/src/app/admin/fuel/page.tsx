import { AdminShell } from "@/components/shells/admin-shell";

export default function AdminFuelPage() {
  return (
    <AdminShell title="Fuel and expenses" activeNav="fuel">
      <div className="rounded-panel border border-rule bg-sheet p-6 space-y-3">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Fuel & expense log
        </h2>
        <p className="text-14 text-slate">
          Full-to-full and reserve-to-reserve mileage entries will populate here in Phase 5.
        </p>
      </div>
    </AdminShell>
  );
}
