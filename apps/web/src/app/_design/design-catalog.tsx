"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusTag } from "@/components/ui/status-tag";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToastProvider, useToast } from "@/components/ui/toast";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DriverShell } from "@/components/shells/driver-shell";
import { AdminShell } from "@/components/shells/admin-shell";
import { colors, radius, typeScale } from "@vkm/tokens";

function ToastDemoButtons() {
  const { toast } = useToast();

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="secondary"
        onClick={() =>
          toast({
            title: "Trip started",
            description: "Vehicle KA-01-AB-1234 active at 25,150 km",
            variant: "success",
          })
        }
      >
        Trigger success toast
      </Button>

      <Button
        variant="secondary"
        onClick={() =>
          toast({
            title: "Trip closed with unverified end",
            description: "Closure recorded. Reading awaiting review.",
            variant: "unverified",
          })
        }
      >
        Trigger unverified toast
      </Button>

      <Button
        variant="secondary"
        onClick={() =>
          toast({
            title: "Reading out of range",
            description: "Odometer cannot be lower than start km (25,150).",
            variant: "destructive",
          })
        }
      >
        Trigger error toast
      </Button>
    </div>
  );
}

export function DesignCatalog() {
  const [shellView, setShellView] = React.useState<"components" | "driver" | "admin">(
    "components",
  );
  const [inputVal, setInputVal] = React.useState("25150");
  const [checked, setChecked] = React.useState(true);

  if (shellView === "driver") {
    return (
      <div>
        <div className="p-3 bg-sheet border-b border-rule flex items-center justify-between">
          <span className="text-13 text-slate">Driver shell preview (mobile width)</span>
          <Button size="sm" variant="secondary" onClick={() => setShellView("components")}>
            Back to catalog
          </Button>
        </div>
        <DriverShell
          title="Start trip"
          driverName="Ramesh Kumar"
          actionBar={
            <Button className="w-full" size="lg">
              Start trip
            </Button>
          }
        >
          <div className="space-y-4">
            <div className="rounded-panel border border-rule bg-sheet p-4 space-y-3">
              <div className="text-13 text-slate">Assigned vehicle</div>
              <div className="font-condensed text-23 font-bold text-ink">
                KA-01-AB-1234
              </div>
              <div className="text-14 text-slate">
                Tata Ace Gold (Diesel)
              </div>
            </div>

            <Field
              label="Starting odometer reading (km)"
              hint="Check the dashboard display before turning ignition."
            >
              <Input
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                placeholder="Enter km reading"
              />
            </Field>

            <Field
              label="Trip destination (optional)"
              hint="Primary destination or route for today"
            >
              <Input placeholder="e.g. Warehouse 4 to Electronic City" />
            </Field>
          </div>
        </DriverShell>
      </div>
    );
  }

  if (shellView === "admin") {
    return (
      <div>
        <div className="p-3 bg-sheet border-b border-rule flex items-center justify-between">
          <span className="text-13 text-slate">Admin shell preview (1200px ledger)</span>
          <Button size="sm" variant="secondary" onClick={() => setShellView("components")}>
            Back to catalog
          </Button>
        </div>
        <AdminShell title="On the road now" activeNav="trips">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-condensed text-19 font-semibold text-ink">
                  Active fleet trips
                </h2>
                <p className="text-13 text-slate">
                  Vehicles currently on duty. Dense table with 40px rows and sticky headers.
                </p>
              </div>
              <Button size="sm">Download CSV</Button>
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Registration</TableHead>
                  <TableHead>Driver</TableHead>
                  <TableHead className="text-right">Start km</TableHead>
                  <TableHead>Started at</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="font-medium">KA-01-AB-1234</TableCell>
                  <TableCell>Ramesh Kumar</TableCell>
                  <TableCell className="text-right">25,150</TableCell>
                  <TableCell>Today, 06:30 UTC</TableCell>
                  <TableCell>
                    <StatusTag variant="verified">Live</StatusTag>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="secondary">View</Button>
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="font-medium">KA-04-CD-5678</TableCell>
                  <TableCell>Suresh Nair</TableCell>
                  <TableCell className="text-right">18,400</TableCell>
                  <TableCell>Yesterday, 14:10 UTC</TableCell>
                  <TableCell>
                    <StatusTag variant="unverified">Unverified</StatusTag>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="secondary">Review</Button>
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="font-medium">DL-01-EF-9012</TableCell>
                  <TableCell>Amit Patel</TableCell>
                  <TableCell className="text-right">42,910</TableCell>
                  <TableCell>Today, 08:45 UTC</TableCell>
                  <TableCell>
                    <StatusTag variant="pending">Pending</StatusTag>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="secondary">View</Button>
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </AdminShell>
      </div>
    );
  }

  return (
    <ToastProvider>
      <div className="min-h-screen bg-chalk text-ink p-4 sm:p-8 space-y-8 max-w-5xl mx-auto">
        {/* Header */}
        <header className="border-b border-rule pb-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-condensed text-28 font-bold text-signboard">
                VKM Design Catalog
              </span>
              <span className="rounded-button border border-rule bg-sheet px-2 py-0.5 text-13 text-slate">
                Dev only
              </span>
            </div>
            <p className="text-14 text-slate mt-1">
              Live token review, accessibility testing, and restyled component catalog.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => setShellView("driver")}
            >
              Driver shell preview
            </Button>
            <Button
              variant="secondary"
              onClick={() => setShellView("admin")}
            >
              Admin shell preview
            </Button>
          </div>
        </header>

        {/* Section 1: Milestone tokens */}
        <section className="rounded-panel border border-rule bg-sheet p-5 space-y-4">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            Milestone color tokens
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="border border-rule rounded-panel p-3 bg-chalk">
              <div className="text-14 font-semibold text-ink">chalk</div>
              <div className="text-13 text-slate">{colors.chalk}</div>
              <div className="text-13 text-slate mt-1">Page background</div>
            </div>

            <div className="border border-rule rounded-panel p-3 bg-sheet">
              <div className="text-14 font-semibold text-ink">sheet</div>
              <div className="text-13 text-slate">{colors.sheet}</div>
              <div className="text-13 text-slate mt-1">Panel & form surface</div>
            </div>

            <div className="border border-rule rounded-panel p-3 bg-ink text-sheet">
              <div className="text-14 font-semibold text-sheet">ink</div>
              <div className="text-13 text-chalk">{colors.ink}</div>
              <div className="text-13 text-chalk mt-1">Primary text</div>
            </div>

            <div className="border border-rule rounded-panel p-3 bg-slate text-sheet">
              <div className="text-14 font-semibold text-sheet">slate</div>
              <div className="text-13 text-chalk">{colors.slate}</div>
              <div className="text-13 text-chalk mt-1">Secondary text (4.9:1)</div>
            </div>

            <div className="border border-rule rounded-panel p-3 bg-signboard text-sheet">
              <div className="text-14 font-semibold text-sheet">signboard</div>
              <div className="text-13 text-chalk">{colors.signboard}</div>
              <div className="text-13 text-chalk mt-1">Primary actions & ring</div>
            </div>

            <div className="border border-rule rounded-panel p-3 bg-milestone text-ink">
              <div className="text-14 font-semibold text-ink">milestone</div>
              <div className="text-13 text-ink/80">{colors.milestone}</div>
              <div className="text-13 text-ink/80 mt-1">Unverified state only</div>
            </div>

            <div className="border border-rule rounded-panel p-3 bg-brake text-sheet">
              <div className="text-14 font-semibold text-sheet">brake</div>
              <div className="text-13 text-chalk">{colors.brake}</div>
              <div className="text-13 text-chalk mt-1">Errors & destructive</div>
            </div>

            <div className="border border-rule rounded-panel p-3 bg-sheet">
              <div className="text-14 font-semibold text-ink">rule</div>
              <div className="text-13 text-slate">ink at 14%</div>
              <div className="text-13 text-slate mt-1">Dividers & borders</div>
            </div>
          </div>
        </section>

        {/* Section 2: Typography scale */}
        <section className="rounded-panel border border-rule bg-sheet p-5 space-y-4">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            Type scale & highway numerals
          </h2>
          <div className="divide-y divide-rule border border-rule rounded-panel overflow-hidden">
            {Object.entries(typeScale).map(([step, def]) => (
              <div key={step} className="p-3 flex items-baseline justify-between gap-4">
                <span className="text-13 text-slate w-20 shrink-0">
                  Step {step} ({def.fontSize})
                </span>
                <span
                  style={{ fontSize: def.fontSize, lineHeight: def.lineHeight }}
                  className="font-medium text-ink tabular-nums truncate"
                >
                  Odometer reading 25,150 km logged across 42 trips
                </span>
                <span
                  style={{ fontSize: def.fontSize, lineHeight: def.lineHeight }}
                  className="font-condensed font-semibold text-ink tabular-nums shrink-0"
                >
                  25,150 KM
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Section 3: Buttons */}
        <section className="rounded-panel border border-rule bg-sheet p-5 space-y-4">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            Buttons (3px radius, min 44px target)
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary">Start trip</Button>
            <Button variant="secondary">View logbook</Button>
            <Button variant="destructive">Void trip</Button>
            <Button variant="ghost">Cancel</Button>
            <Button variant="link">Need help?</Button>
            <Button disabled>Deactivated</Button>
            <Button size="sm">Small action</Button>
            <Button size="lg">Primary thumb button</Button>
          </div>
        </section>

        {/* Section 4: Form controls and Field component */}
        <section className="rounded-panel border border-rule bg-sheet p-5 space-y-4">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            Form controls & Field with aria-describedby
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field
              id="field-reading"
              label="Current odometer reading"
              hint="Check the vehicle cluster before starting"
              required
            >
              <Input
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                placeholder="e.g. 25150"
              />
            </Field>

            <Field
              id="field-error-example"
              label="Odometer reading (with validation error)"
              error="That reading is lower than the last recorded reading (25,150 km)."
            >
              <Input defaultValue="24000" />
            </Field>

            <Field
              id="field-vehicle"
              label="Select active vehicle"
              hint="Only available fleet vehicles are listed"
            >
              <Select defaultValue="v1">
                <SelectTrigger>
                  <SelectValue placeholder="Choose a vehicle" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="v1">KA-01-AB-1234 (Tata Ace)</SelectItem>
                  <SelectItem value="v2">KA-04-CD-5678 (Mahindra Bolero)</SelectItem>
                  <SelectItem value="v3">DL-01-EF-9012 (Ashok Leyland Dost)</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <Field
              id="field-notes"
              label="Trip notes (optional)"
              hint="Mention any vehicle handover observations"
            >
              <Textarea placeholder="Condition observations or route remarks" />
            </Field>
          </div>

          <div className="pt-2 flex items-center gap-2">
            <Checkbox
              id="terms-check"
              checked={checked}
              onCheckedChange={(val) => setChecked(val === true)}
            />
            <Label htmlFor="terms-check" className="cursor-pointer">
              I confirmed the fuel indicator is above reserve level
            </Label>
          </div>
        </section>

        {/* Section 5: StatusTag */}
        <section className="rounded-panel border border-rule bg-sheet p-5 space-y-4">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            StatusTag component
          </h2>
          <p className="text-13 text-slate">
            Strict milestone semantics: yellow is reserved strictly for unverified records with ink text.
          </p>
          <div className="flex flex-wrap gap-3">
            <StatusTag variant="verified">Verified reading</StatusTag>
            <StatusTag variant="unverified">Unverified</StatusTag>
            <StatusTag variant="pending">Awaiting review</StatusTag>
            <StatusTag variant="error">Odometer mismatch</StatusTag>
          </div>
        </section>

        {/* Section 6: Dialog, Popover, Tabs, Toast */}
        <section className="rounded-panel border border-rule bg-sheet p-5 space-y-4">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            Overlays & interactive primitives
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {/* Dialog */}
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="secondary">Open confirmation dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Confirm trip closure</DialogTitle>
                  <DialogDescription>
                    End reading 25,300 km logged. Total distance 150 km will be recorded.
                  </DialogDescription>
                </DialogHeader>
                <div className="py-2 text-14 text-slate">
                  This transaction locks the vehicle record and updates the ledger.
                </div>
                <DialogFooter>
                  <Button variant="primary">Confirm and close</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* Popover */}
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="secondary">Open popover</Button>
              </PopoverTrigger>
              <PopoverContent>
                <div className="space-y-2">
                  <div className="text-14 font-semibold text-ink">Odometer anchor</div>
                  <div className="text-13 text-slate">
                    Last verified reading recorded by Suresh Nair at 14:10 UTC yesterday.
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* Toast triggers */}
          <div className="pt-2 space-y-2">
            <div className="text-13 font-medium text-slate">Toast triggers:</div>
            <ToastDemoButtons />
          </div>

          {/* Tabs */}
          <div className="pt-3">
            <Tabs defaultValue="overview">
              <TabsList>
                <TabsTrigger value="overview">Trip overview</TabsTrigger>
                <TabsTrigger value="history">Odometer history</TabsTrigger>
                <TabsTrigger value="expenses">Linked expenses</TabsTrigger>
              </TabsList>
              <TabsContent value="overview">
                <div className="rounded-panel border border-rule bg-chalk/30 p-4 text-14 text-slate">
                  Trip began at 06:30 UTC. Vehicle currently active on Bangalore-Hosur corridor.
                </div>
              </TabsContent>
              <TabsContent value="history">
                <div className="rounded-panel border border-rule bg-chalk/30 p-4 text-14 text-slate">
                  Timeline readings: 25,000 km (Start) → 25,150 km (Fuel).
                </div>
              </TabsContent>
              <TabsContent value="expenses">
                <div className="rounded-panel border border-rule bg-chalk/30 p-4 text-14 text-slate">
                  No unverified expenses attached to this trip.
                </div>
              </TabsContent>
            </Tabs>
          </div>
        </section>

        {/* Section 7: Dense ledger table */}
        <section className="rounded-panel border border-rule bg-sheet p-5 space-y-4">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            Dense ledger table (40px rows, sticky header, right-aligned numbers)
          </h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Vehicle</TableHead>
                <TableHead>Driver</TableHead>
                <TableHead className="text-right">Distance (km)</TableHead>
                <TableHead className="text-right">Amount (INR)</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">KA-01-AB-1234</TableCell>
                <TableCell>Ramesh Kumar</TableCell>
                <TableCell className="text-right">150</TableCell>
                <TableCell className="text-right">1,850.00</TableCell>
                <TableCell>
                  <StatusTag variant="verified">Verified</StatusTag>
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">KA-04-CD-5678</TableCell>
                <TableCell>Suresh Nair</TableCell>
                <TableCell className="text-right">410</TableCell>
                <TableCell className="text-right">4,200.00</TableCell>
                <TableCell>
                  <StatusTag variant="unverified">Unverified</StatusTag>
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">DL-01-EF-9012</TableCell>
                <TableCell>Amit Patel</TableCell>
                <TableCell className="text-right">0</TableCell>
                <TableCell className="text-right">0.00</TableCell>
                <TableCell>
                  <StatusTag variant="error">Zero distance</StatusTag>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </section>

        {/* Section 8: Skeleton */}
        <section className="rounded-panel border border-rule bg-sheet p-5 space-y-4">
          <h2 className="font-condensed text-19 font-semibold text-ink">
            Skeletons (no pulsing gradients or glowing blobs)
          </h2>
          <div className="space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        </section>

        {/* Footer info */}
        <footer className="border-t border-rule pt-4 text-13 text-slate flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <span>Vehicle KM Management System · Milestone Foundation</span>
          <span>Radii: {radius.button} (button/input), {radius.panel} (panel), {radius.dialog} (dialog)</span>
        </footer>
      </div>
    </ToastProvider>
  );
}
