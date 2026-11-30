import { AdminShell } from "@/components/shells/admin-shell";
import { AdminFuelAndExpensesClient } from "./admin-fuel-records-client";

export default function AdminFuelPage() {
  return (
    <AdminShell title="Fuel and expenses" activeNav="fuel">
      <AdminFuelAndExpensesClient />
    </AdminShell>
  );
}
