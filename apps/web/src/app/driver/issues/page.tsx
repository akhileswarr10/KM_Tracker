import { DriverShell } from "@/components/shells/driver-shell";
import { Button } from "@/components/ui/button";

export default function DriverIssuesPage() {
  return (
    <DriverShell
      title="Issues"
      activeNav="issues"
      actionBar={
        <Button className="w-full" size="lg">
          Report vehicle issue
        </Button>
      }
    >
      <div className="rounded-panel border border-rule bg-sheet p-4 space-y-2">
        <h2 className="font-condensed text-19 font-semibold text-ink">
          Reported issues
        </h2>
        <p className="text-14 text-slate">
          No open issues for your assigned vehicles.
        </p>
      </div>
    </DriverShell>
  );
}
