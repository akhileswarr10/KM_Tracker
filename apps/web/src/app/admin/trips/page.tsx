import { Suspense } from "react";
import { AdminShell } from "@/components/shells/admin-shell";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminTripHistoryClient } from "./admin-trip-history-client";
import { AdminTripsClient } from "./admin-trips-client";

export default function AdminTripsPage() {
  return (
    <AdminShell title="Trips and review queue" activeNav="trips">
      <Tabs defaultValue="history" className="space-y-4">
        <TabsList>
          <TabsTrigger value="history">All trips</TabsTrigger>
          <TabsTrigger value="review">Review queue</TabsTrigger>
        </TabsList>

        <TabsContent value="history">
          <Suspense
            fallback={
              <div className="rounded-panel border border-rule bg-sheet p-6 text-14 text-slate">
                Loading trip history...
              </div>
            }
          >
            <AdminTripHistoryClient />
          </Suspense>
        </TabsContent>

        <TabsContent value="review">
          <AdminTripsClient />
        </TabsContent>
      </Tabs>
    </AdminShell>
  );
}
