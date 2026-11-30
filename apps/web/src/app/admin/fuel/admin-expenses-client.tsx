"use client";

import * as React from "react";
import type { ExpenseDto } from "@vkm/validators";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusTag } from "@/components/ui/status-tag";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { formatInr } from "@/lib/format-money";

interface VehicleOption {
  id: string;
  registrationNo: string;
  name: string;
}

interface ExpenseTotalsDto {
  totalAmount: string;
  count: number;
}

const CATEGORIES = [
  "FUEL",
  "MAINTENANCE",
  "REPAIRS",
  "INSURANCE",
  "PUC",
  "TYRES",
  "OTHER",
] as const;

const CATEGORY_LABELS: Record<(typeof CATEGORIES)[number], string> = {
  FUEL: "Fuel",
  MAINTENANCE: "Maintenance",
  REPAIRS: "Repairs",
  INSURANCE: "Insurance",
  PUC: "PUC",
  TYRES: "Tyres",
  OTHER: "Other",
};

function todayIstIso(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function AdminExpensesClient() {
  const [items, setItems] = React.useState<ExpenseDto[]>([]);
  const [totals, setTotals] = React.useState<ExpenseTotalsDto>({ totalAmount: "0.00", count: 0 });
  const [vehicles, setVehicles] = React.useState<VehicleOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Filters
  const [filterVehicleId, setFilterVehicleId] = React.useState<string>("ALL");
  const [filterCategory, setFilterCategory] = React.useState<string>("ALL");
  const [filterFrom, setFilterFrom] = React.useState<string>("");
  const [filterTo, setFilterTo] = React.useState<string>("");
  const [includeVoided, setIncludeVoided] = React.useState<boolean>(false);

  // Create/Edit dialog
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ExpenseDto | null>(null);
  const [formVehicleId, setFormVehicleId] = React.useState<string>("");
  const [formCategory, setFormCategory] = React.useState<string>("FUEL");
  const [formAmount, setFormAmount] = React.useState<string>("");
  const [formDate, setFormDate] = React.useState<string>(todayIstIso);
  const [formDescription, setFormDescription] = React.useState<string>("");
  const [submitting, setSubmitting] = React.useState(false);

  // Void dialog
  const [voidTarget, setVoidTarget] = React.useState<ExpenseDto | null>(null);
  const [voidReason, setVoidReason] = React.useState<string>("");

  const loadExpenses = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterVehicleId !== "ALL") params.set("vehicleId", filterVehicleId);
      if (filterCategory !== "ALL") params.set("category", filterCategory);
      if (filterFrom) params.set("from", filterFrom);
      if (filterTo) params.set("to", filterTo);
      if (includeVoided) params.set("includeVoided", "true");
      params.set("pageSize", "100");

      const res = await fetch(`/api/v1/expenses?${params.toString()}`);
      const json = (await res.json()) as {
        data?: ExpenseDto[];
        meta?: { totals?: ExpenseTotalsDto };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Could not load expenses.");
        return;
      }
      setItems(json.data);
      setTotals(json.meta?.totals ?? { totalAmount: "0.00", count: 0 });
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }, [filterVehicleId, filterCategory, filterFrom, filterTo, includeVoided]);

  React.useEffect(() => {
    async function loadVehicles() {
      try {
        const res = await fetch("/api/v1/vehicles?pageSize=100");
        const json = (await res.json()) as { data?: VehicleOption[] };
        if (res.ok && json.data) {
          setVehicles(json.data);
        }
      } catch {
        // Non-blocking; filter shows All vehicles if vehicles fail to load
      }
    }
    void loadVehicles();
  }, []);

  React.useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  function openCreate() {
    setEditing(null);
    setFormVehicleId(vehicles[0]?.id ?? "");
    setFormCategory("FUEL");
    setFormAmount("");
    setFormDate(todayIstIso());
    setFormDescription("");
    setError(null);
    setFormOpen(true);
  }

  function openEdit(expense: ExpenseDto) {
    setEditing(expense);
    setFormVehicleId(expense.vehicleId);
    setFormCategory(expense.category);
    setFormAmount(expense.amount);
    setFormDate(expense.expenseDate);
    setFormDescription(expense.description ?? "");
    setError(null);
    setFormOpen(true);
  }

  async function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const payload = {
        vehicleId: formVehicleId,
        category: formCategory,
        amount: formAmount.trim(),
        expenseDate: formDate,
        description: formDescription.trim() || undefined,
      };

      const res = editing
        ? await fetch(`/api/v1/expenses/${editing.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...payload,
              description: formDescription.trim() || null,
            }),
          })
        : await fetch("/api/v1/expenses", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": crypto.randomUUID(),
            },
            body: JSON.stringify(payload),
          });

      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not save expense.");
        return;
      }

      setFormOpen(false);
      await loadExpenses();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoidExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!voidTarget || submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/v1/expenses/${voidTarget.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not void expense.");
        return;
      }
      setVoidTarget(null);
      setVoidReason("");
      await loadExpenses();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-panel border border-rule bg-sheet p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-48">
            <Field id="filter-vehicle" label="Vehicle">
              <Select value={filterVehicleId} onValueChange={setFilterVehicleId}>
                <SelectTrigger id="filter-vehicle">
                  <SelectValue placeholder="All vehicles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All vehicles</SelectItem>
                  {vehicles.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.registrationNo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="w-40">
            <Field id="filter-category" label="Category">
              <Select value={filterCategory} onValueChange={setFilterCategory}>
                <SelectTrigger id="filter-category">
                  <SelectValue placeholder="All categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All categories</SelectItem>
                  {CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="w-36">
            <Field id="filter-from" label="From">
              <Input
                id="filter-from"
                type="date"
                value={filterFrom}
                onChange={(e) => setFilterFrom(e.target.value)}
              />
            </Field>
          </div>

          <div className="w-36">
            <Field id="filter-to" label="To">
              <Input
                id="filter-to"
                type="date"
                value={filterTo}
                onChange={(e) => setFilterTo(e.target.value)}
              />
            </Field>
          </div>

          <label className="flex h-10 items-center gap-2 text-14 text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={includeVoided}
              onChange={(e) => setIncludeVoided(e.target.checked)}
              className="h-4 w-4 accent-signboard"
            />
            Show voided
          </label>
        </div>

        <Button type="button" onClick={openCreate}>
          Add expense
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-panel border border-brake bg-sheet p-3 text-14 text-brake">
          {error}
        </div>
      )}

      <div className="rounded-panel border border-rule bg-sheet overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Vehicle</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Added by</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-slate py-6">
                  Loading expenses...
                </TableCell>
              </TableRow>
            ) : items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-slate py-6">
                  No expenses match these filters.
                </TableCell>
              </TableRow>
            ) : (
              items.map((exp) => {
                const isVoided = exp.voidedAt !== null;
                return (
                  <TableRow key={exp.id} className={isVoided ? "opacity-60" : undefined}>
                    <TableCell className="tabular-nums whitespace-nowrap">
                      {exp.expenseDate}
                    </TableCell>
                    <TableCell className="font-medium whitespace-nowrap">
                      {exp.vehicle?.registrationNo ?? exp.vehicleId}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span>{CATEGORY_LABELS[exp.category]}</span>
                        {isVoided && <StatusTag variant="error">Voided</StatusTag>}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[260px] truncate text-slate">
                      {exp.description ?? "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-slate">
                      {exp.addedBy?.name ?? "—"}
                    </TableCell>
                    <TableCell className="text-right font-condensed text-16 font-semibold tabular-nums whitespace-nowrap">
                      {formatInr(exp.amount)}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {!isVoided && (
                        <div className="inline-flex gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => openEdit(exp)}
                          >
                            Edit
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setVoidTarget(exp);
                              setVoidReason("");
                            }}
                          >
                            Void
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}

            <TableRow className="bg-chalk font-semibold border-t-2 border-rule">
              <TableCell colSpan={5}>
                Totals ({totals.count} active {totals.count === 1 ? "entry" : "entries"})
              </TableCell>
              <TableCell className="text-right font-condensed text-19 font-semibold tabular-nums text-ink">
                {formatInr(totals.totalAmount)}
              </TableCell>
              <TableCell />
            </TableRow>
          </TableBody>
        </Table>
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit expense" : "Add expense"}</DialogTitle>
            <DialogDescription>
              Enter the expense amount in INR. All changes are recorded in the audit log.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSaveExpense(e)} className="space-y-4">
            <Field id="expense-vehicle" label="Vehicle">
              <Select value={formVehicleId} onValueChange={setFormVehicleId}>
                <SelectTrigger id="expense-vehicle">
                  <SelectValue placeholder="Select vehicle" />
                </SelectTrigger>
                <SelectContent>
                  {vehicles.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.registrationNo} — {v.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field id="expense-category" label="Category">
                <Select value={formCategory} onValueChange={setFormCategory}>
                  <SelectTrigger id="expense-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {CATEGORY_LABELS[cat]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field id="expense-date" label="Date">
                <Input
                  id="expense-date"
                  type="date"
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  required
                />
              </Field>
            </div>

            <Field id="expense-amount" label="Amount (INR)">
              <Input
                id="expense-amount"
                type="text"
                inputMode="decimal"
                placeholder="e.g. 1250.50"
                value={formAmount}
                onChange={(e) => setFormAmount(e.target.value)}
                required
              />
            </Field>

            <Field id="expense-description" label="Description (optional)">
              <Textarea
                id="expense-description"
                rows={2}
                placeholder="Receipt number or short note"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
              />
            </Field>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setFormOpen(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting || !formVehicleId}>
                {submitting ? "Saving" : "Save expense"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={voidTarget !== null} onOpenChange={(open) => !open && setVoidTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Void expense</DialogTitle>
            <DialogDescription>
              Voided expenses remain in the audit log but are excluded from all totals.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleVoidExpense(e)} className="space-y-4">
            <Field id="void-reason" label="Reason">
              <Textarea
                id="void-reason"
                rows={2}
                placeholder="Explain why this expense is being voided"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                required
              />
            </Field>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setVoidTarget(null)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={submitting || !voidReason.trim()}>
                {submitting ? "Voiding" : "Void expense"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
