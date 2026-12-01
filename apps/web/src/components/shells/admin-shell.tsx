import * as React from "react";
import Link from "next/link";
import {
  Compass,
  Truck,
  Users,
  Fuel,
  Wrench,
  FileText,
  Bell,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { UnreadAlertsPill } from "@/components/notifications/unread-alerts-pill";

export interface AdminShellProps {
  title?: string;
  adminName?: string;
  children: React.ReactNode;
  activeNav?:
    | "dashboard"
    | "vehicles"
    | "drivers"
    | "trips"
    | "fuel"
    | "maintenance"
    | "reports"
    | "alerts"
    | "audit";
}

const navItems = [
  { key: "dashboard", label: "Dashboard", href: "/admin", icon: Compass },
  { key: "vehicles", label: "Vehicles", href: "/admin/vehicles", icon: Truck },
  { key: "drivers", label: "Drivers", href: "/admin/drivers", icon: Users },
  { key: "trips", label: "Trips", href: "/admin/trips", icon: Compass },
  { key: "fuel", label: "Fuel and expenses", href: "/admin/fuel", icon: Fuel },
  { key: "maintenance", label: "Maintenance", href: "/admin/maintenance", icon: Wrench },
  { key: "reports", label: "Reports", href: "/admin/reports", icon: FileText },
  { key: "alerts", label: "Alerts", href: "/admin/alerts", icon: Bell },
  { key: "audit", label: "Audit log", href: "/admin/audit", icon: ShieldCheck },
] as const;

export function AdminShell({
  title,
  adminName = "Administrator",
  children,
  activeNav = "dashboard",
}: AdminShellProps) {
  return (
    <div className="flex min-h-screen bg-chalk text-ink">
      {/* Rigid 224px left rail */}
      <aside className="w-[224px] shrink-0 border-r border-rule bg-sheet flex flex-col justify-between">
        <div>
          {/* Brand header */}
          <div className="flex h-14 items-center gap-2 border-b border-rule px-4">
            <span className="font-condensed text-23 font-bold tracking-tight text-signboard">
              VKM
            </span>
            <span className="text-13 text-slate font-medium">Logbook admin</span>
          </div>

          {/* Navigation */}
          <nav aria-label="Admin navigation" className="p-2 space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.key;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-2.5 rounded-button px-3 py-2 text-14 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-signboard focus-visible:outline-offset-2 min-h-[38px]",
                    isActive
                      ? "bg-chalk text-ink font-semibold border border-rule"
                      : "text-slate hover:bg-chalk/50 hover:text-ink",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.key === "alerts" && <UnreadAlertsPill />}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* User bar */}
        <div className="border-t border-rule p-3 text-13 text-slate space-y-2">
          <div>
            <div className="font-medium text-ink truncate">{adminName}</div>
            <div className="text-13 text-slate">Desk console</div>
          </div>
          <SignOutButton />
        </div>
      </aside>

      {/* Main content up to 1200px */}
      <div className="flex-1 flex flex-col min-w-0">
        {title && (
          <header className="flex h-14 items-center justify-between border-b border-rule bg-sheet px-6">
            <h1 className="font-condensed text-23 font-semibold text-ink">
              {title}
            </h1>
          </header>
        )}
        <main className="flex-1 p-6">
          <div className="max-w-[1200px] mx-auto w-full space-y-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
