import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-chalk flex flex-col items-center justify-center p-4 text-center">
      <div className="max-w-md w-full rounded-panel border border-rule bg-sheet p-8 space-y-4">
        <span className="font-condensed text-34 font-bold text-signboard">
          VKM
        </span>
        <h1 className="font-condensed text-23 font-semibold text-ink">
          Vehicle KM Management System
        </h1>
        <p className="text-14 text-slate">
          Logbook for drivers and administrators. Track usage, trips, fuel, and mileage.
        </p>
        <div className="pt-2 flex flex-col sm:flex-row gap-2 justify-center">
          <Button asChild variant="primary">
            <Link href="/driver/trips">Driver logbook</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/admin">Admin ledger</Link>
          </Button>
          {process.env.NODE_ENV !== "production" && (
            <Button asChild variant="ghost">
              <Link href="/_design">Design catalog</Link>
            </Button>
          )}
        </div>
      </div>
    </main>
  );
}
