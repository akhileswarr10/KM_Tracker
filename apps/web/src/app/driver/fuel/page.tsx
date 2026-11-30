import { DriverShell } from "@/components/shells/driver-shell";
import { Button } from "@/components/ui/button";

export default function DriverFuelPage() {
  return (
    <DriverShell
      title="Fuel"
      activeNav="fuel"
      actionBar={
        <Button className="w-full" size="lg">
          Log fuel fill-up
        </Button>
      }
    >
      <div className="rounded-panel border border-rule bg-sheet p-4 space-y-2">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Fuel entries
        </h2>
        <p className="text-14 text-slate">
          No fuel recorded today. Enter fuel details when you fill the tank.
        </p>
      </div>
    </DriverShell>
  );
}
