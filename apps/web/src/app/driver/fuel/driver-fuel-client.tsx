"use client";

import * as React from "react";
import type { AvailableVehicleDto, ExpenseDto } from "@vkm/validators";
import { DriverShell } from "@/components/shells/driver-shell";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatInr } from "@/lib/format-money";

const DRIVER_CATEGORIES = [
  { value: "FUEL", label: "Fuel" },
  { value: "OTHER", label: "Other" },
] as const;

function todayIstIso(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function DriverFuelClient() {
  const [vehicles, setVehicles] = React.useState<AvailableVehicleDto[]>([]);
  const [vehicleId, setVehicleId] = React.useState<string>("");
  const [category, setCategory] = React.useState<"FUEL" | "OTHER">("FUEL");
  const [amount, setAmount] = React.useState<string>("");
  const [expenseDate, setExpenseDate] = React.useState<string>(todayIstIso);
  const [description, setDescription] = React.useState<string>("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [savedExpense, setSavedExpense] = React.useState<ExpenseDto | null>(null);
  const inFlightRef = React.useRef(false);

  React.useEffect(() => {
    async function loadVehicles() {
      try {
        const res = await fetch("/api/v1/vehicles/available");
        const json = (await res.json()) as { data?: AvailableVehicleDto[] };
        if (res.ok && json.data && json.data.length > 0) {
          setVehicles(json.data);
          setVehicleId(json.data[0]!.id);
        }
      } catch {
        setError("Could not load vehicles. Check your connection and try again.");
      }
    }
    void loadVehicles();
  }, []);

  async function handleSubmit() {
    if (inFlightRef.current) return;
    if (!vehicleId) {
      setError("Select a vehicle before saving the expense.");
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    setError(null);
    setSavedExpense(null);

    try {
      const res = await fetch("/api/v1/expenses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          vehicleId,
          category,
          amount: amount.trim(),
          expenseDate,
          description: description.trim() || undefined,
        }),
      });

      const json = (await res.json()) as {
        data?: ExpenseDto;
        error?: { message?: string };
      };

      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Could not save expense. Check the amount and try again.");
        return;
      }

      setSavedExpense(json.data);
      setAmount("");
      setDescription("");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <DriverShell
      title="Expenses"
      activeNav="fuel"
      actionBar={
        <Button
          type="button"
          size="lg"
          className="w-full"
          disabled={submitting || !vehicleId}
          onClick={() => void handleSubmit()}
        >
          {submitting ? "Saving expense" : "Save expense"}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {error && (
          <div role="alert" className="rounded-panel border border-brake bg-sheet p-3 text-14 text-brake">
            {error}
          </div>
        )}

        {savedExpense && (
          <div
            role="status"
            className="rounded-panel border border-signboard bg-sheet p-4 text-14 text-ink"
          >
            Expense recorded: {formatInr(savedExpense.amount)} ({savedExpense.category.toLowerCase()}).
          </div>
        )}

        <section className="flex flex-col gap-4 rounded-panel border border-rule bg-sheet p-4">
          <div className="border-b border-rule pb-3">
            <h2 className="font-condensed text-23 font-semibold text-ink">
              Add expense
            </h2>
            <p className="text-14 text-slate">
              Record fuel or other trip expenses in INR.
            </p>
          </div>

          <Field id="driver-expense-vehicle" label="Vehicle">
            <Select value={vehicleId} onValueChange={setVehicleId}>
              <SelectTrigger id="driver-expense-vehicle">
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

          <Field id="driver-expense-category" label="Category">
            <Select
              value={category}
              onValueChange={(val) => setCategory(val as "FUEL" | "OTHER")}
            >
              <SelectTrigger id="driver-expense-category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DRIVER_CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field id="driver-expense-amount" label="Amount (INR)">
            <Input
              id="driver-expense-amount"
              type="text"
              inputMode="decimal"
              placeholder="e.g. 500.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <Field id="driver-expense-date" label="Date">
            <Input
              id="driver-expense-date"
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              disabled={submitting}
            />
          </Field>

          <Field id="driver-expense-description" label="Description (optional)">
            <Textarea
              id="driver-expense-description"
              rows={2}
              placeholder="Pump name, toll plaza, or note"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
            />
          </Field>
        </section>
      </div>
    </DriverShell>
  );
}
