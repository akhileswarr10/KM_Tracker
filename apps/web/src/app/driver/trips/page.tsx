import { DriverShell } from "@/components/shells/driver-shell";
import { Button } from "@/components/ui/button";

export default function DriverTripsPage() {
  return (
    <DriverShell
      title="Trips"
      activeNav="trips"
      actionBar={
        <Button className="w-full" size="lg">
          Start new trip
        </Button>
      }
    >
      <div className="rounded-panel border border-rule bg-sheet p-4 space-y-2">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Today&apos;s trip log
        </h2>
        <p className="text-14 text-slate">
          No active trip right now. Tap the button below to start one.
        </p>
      </div>
    </DriverShell>
  );
}
