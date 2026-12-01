import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function OfflinePage() {
  return (
    <main className="min-h-screen bg-chalk px-4 py-8 flex items-center justify-center">
      <div className="w-full max-w-md rounded-panel border border-rule bg-sheet p-6 space-y-4">
        <span className="font-condensed text-23 font-bold text-signboard">VKM</span>
        <h1 className="font-condensed text-23 font-semibold text-ink">
          You are offline
        </h1>
        <p className="text-15 text-slate">
          Vehicle KM needs a live connection to read odometer records and save trips. Check your signal and try again.
        </p>
        <Button asChild size="lg" className="min-h-[44px] w-full">
          <Link href="/driver">Try again</Link>
        </Button>
      </div>
    </main>
  );
}
