import { DriverShell } from "@/components/shells/driver-shell";
import { Button } from "@/components/ui/button";

export default function DriverProfilePage() {
  return (
    <DriverShell
      title="Driver profile"
      activeNav="profile"
      actionBar={
        <Button variant="secondary" className="w-full" size="lg">
          Change password
        </Button>
      }
    >
      <div className="rounded-panel border border-rule bg-sheet p-4 space-y-3">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Driver account
        </h2>
        <div className="text-14 text-slate">
          Role: Driver · App timezone: Asia/Kolkata
        </div>
      </div>
    </DriverShell>
  );
}
