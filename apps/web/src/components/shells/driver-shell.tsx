import * as React from "react";
import Link from "next/link";
import { Compass, Fuel, AlertTriangle, User, Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import { UnreadAlertsPill } from "@/components/notifications/unread-alerts-pill";

export interface DriverShellProps {
  title?: string;
  driverName?: string;
  children: React.ReactNode;
  actionBar?: React.ReactNode;
  activeNav?: "trips" | "fuel" | "issues" | "profile";
}

export function DriverShell({
  title = "Vehicle logbook",
  driverName = "Driver",
  children,
  actionBar,
  activeNav = "trips",
}: DriverShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-chalk text-ink">
      {/* Top bar */}
      <header className="sticky top-0 z-20 flex h-14 w-full items-center justify-between border-b border-rule bg-sheet px-4">
        <div className="flex items-center gap-2">
          <span className="font-condensed text-19 font-bold tracking-tight text-signboard">
            VKM
          </span>
          <span className="text-rule font-light">|</span>
          <h1 className="font-condensed text-16 font-semibold text-ink">
            {title}
          </h1>
        </div>
        <div className="flex items-center gap-3 text-13 text-slate">
          <Link
            href="/driver/notifications"
            aria-label="Alerts"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-button px-2 py-1 text-ink hover:bg-chalk"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            <UnreadAlertsPill />
          </Link>
          <span>{driverName}</span>
        </div>
      </header>

      {/* Main content: single column, mobile first, left aligned */}
      <main className="flex-1 w-full max-w-lg mx-auto px-4 py-5 pb-28">
        {children}
      </main>

      {/* Persistent bottom thumb-zone container */}
      <div className="fixed bottom-0 left-0 right-0 z-30 flex flex-col bg-sheet border-t border-rule">
        {/* Optional action bar (primary thumb action) */}
        {actionBar && (
          <div className="w-full max-w-lg mx-auto p-3.5 pb-2">
            {actionBar}
          </div>
        )}

        {/* Bottom navigation bar */}
        <nav
          aria-label="Driver navigation"
          className="w-full max-w-lg mx-auto flex h-14 items-center justify-around px-2"
        >
          <Link
            href="/driver/trips"
            className={cn(
              "flex flex-col items-center justify-center min-h-[44px] min-w-[56px] text-13 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-signboard focus-visible:outline-offset-2 rounded-button",
              activeNav === "trips" ? "text-signboard" : "text-slate hover:text-ink",
            )}
          >
            <Compass className="h-5 w-5" aria-hidden="true" />
            <span className="mt-0.5">Trips</span>
          </Link>

          <Link
            href="/driver/fuel"
            className={cn(
              "flex flex-col items-center justify-center min-h-[44px] min-w-[56px] text-13 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-signboard focus-visible:outline-offset-2 rounded-button",
              activeNav === "fuel" ? "text-signboard" : "text-slate hover:text-ink",
            )}
          >
            <Fuel className="h-5 w-5" aria-hidden="true" />
            <span className="mt-0.5">Fuel</span>
          </Link>

          <Link
            href="/driver/issues"
            className={cn(
              "flex flex-col items-center justify-center min-h-[44px] min-w-[56px] text-13 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-signboard focus-visible:outline-offset-2 rounded-button",
              activeNav === "issues" ? "text-signboard" : "text-slate hover:text-ink",
            )}
          >
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            <span className="mt-0.5">Issues</span>
          </Link>

          <Link
            href="/driver/profile"
            className={cn(
              "flex flex-col items-center justify-center min-h-[44px] min-w-[56px] text-13 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-signboard focus-visible:outline-offset-2 rounded-button",
              activeNav === "profile" ? "text-signboard" : "text-slate hover:text-ink",
            )}
          >
            <User className="h-5 w-5" aria-hidden="true" />
            <span className="mt-0.5">Profile</span>
          </Link>
        </nav>
      </div>
    </div>
  );
}
