import { AdminShell } from "@/components/shells/admin-shell";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminHandoversClient } from "./admin-handovers-client";
import { AdminIssuesClient } from "./admin-issues-client";
import { AdminMaintenanceClient } from "./admin-maintenance-client";

export default function AdminMaintenancePage() {
  return (
    <AdminShell title="Maintenance, issues, and handovers" activeNav="maintenance">
      <Tabs defaultValue="maintenance" className="space-y-4">
        <TabsList>
          <TabsTrigger value="maintenance">Maintenance</TabsTrigger>
          <TabsTrigger value="issues">Vehicle issues</TabsTrigger>
          <TabsTrigger value="handovers">Handovers</TabsTrigger>
        </TabsList>

        <TabsContent value="maintenance">
          <AdminMaintenanceClient />
        </TabsContent>

        <TabsContent value="issues">
          <AdminIssuesClient />
        </TabsContent>

        <TabsContent value="handovers">
          <AdminHandoversClient />
        </TabsContent>
      </Tabs>
    </AdminShell>
  );
}
