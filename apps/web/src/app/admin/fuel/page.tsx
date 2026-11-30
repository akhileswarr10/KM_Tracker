import { AdminShell } from "@/components/shells/admin-shell";
import { AdminExpensesClient } from "./admin-expenses-client";

export default function AdminFuelPage() {
  return (
    <AdminShell title="Fuel and expenses" activeNav="fuel">
      <AdminExpensesClient />
    </AdminShell>
  );
}
