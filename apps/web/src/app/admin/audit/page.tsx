import { AdminShell } from "@/components/shells/admin-shell";
import { AdminAuditClient } from "./admin-audit-client";

export default function AdminAuditPage() {
  return (
    <AdminShell title="Audit log" activeNav="audit">
      <AdminAuditClient />
    </AdminShell>
  );
}
