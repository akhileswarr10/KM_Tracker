"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import {
  formatOdometerCells,
  parseOdometerDigits,
  sanitizeOdometerInput,
  validateOdometerRange,
} from "./odometer-utils";

export interface OdometerInputProps {
  id?: string;
  label: string;
  lastReadingKm: number;
  maxAllowedKm?: number | null;
  value: number | null;
  onChange: (value: number | null) => void;
  disabled?: boolean;
  serverError?: string | null;
  autoFocus?: boolean;
}

/**
 * DESIGN_BRIEF section 6: condensed digit cells with thousands grouping,
 * last known reading as a quiet ghost above, inline range check, and one real
 * numeric input behind the cells for native mobile keypad, paste, and screen readers.
 */
export function OdometerInput({
  id: explicitId,
  label,
  lastReadingKm,
  maxAllowedKm = null,
  value,
  onChange,
  disabled = false,
  serverError = null,
  autoFocus = false,
}: OdometerInputProps) {
  const generatedId = React.useId();
  const id = explicitId ?? generatedId;
  const ghostId = `${id}-ghost`;
  const statusId = `${id}-status`;
  const [isFocused, setIsFocused] = React.useState(false);
  const [hasInteracted, setHasInteracted] = React.useState(false);

  const digits = value !== null ? String(value) : "";
  const cells = formatOdometerCells(digits);
  const range = validateOdometerRange(value, lastReadingKm, maxAllowedKm);

  const showInlineError =
    serverError !== null || (hasInteracted && !range.valid && value !== null) || (hasInteracted && range.status === "empty");
  const errorMessage = serverError ?? (showInlineError ? range.message : null);

  function handleTextChange(raw: string) {
    setHasInteracted(true);
    const cleaned = sanitizeOdometerInput(raw);
    onChange(parseOdometerDigits(cleaned));
  }

  function handlePaste(event: React.ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const pasted = event.clipboardData.getData("text");
    handleTextChange(pasted);
  }

  return (
    <div className="flex flex-col gap-2 text-left">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-14 font-medium text-ink">
          {label}
        </label>
        <span id={ghostId} className="text-13 text-slate tabular-nums">
          Last reading: {lastReadingKm.toLocaleString("en-IN")} km
        </span>
      </div>

      <div
        className={cn(
          "relative flex min-h-[56px] w-full items-center justify-between rounded-panel border bg-sheet px-3 py-2 transition-colors",
          errorMessage ? "border-brake" : "border-rule",
          isFocused && "outline-2 outline-signboard outline-offset-2",
          disabled && "opacity-50",
        )}
      >
        {/* Real accessible numeric input spanning the cell box */}
        <input
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          autoFocus={autoFocus}
          disabled={disabled}
          value={digits}
          aria-describedby={`${ghostId} ${statusId}`}
          aria-invalid={errorMessage ? true : undefined}
          onFocus={() => setIsFocused(true)}
          onBlur={() => {
            setIsFocused(false);
            setHasInteracted(true);
          }}
          onChange={(e) => handleTextChange(e.target.value)}
          onPaste={handlePaste}
          className="absolute inset-0 h-full w-full cursor-text opacity-0 text-16"
        />

        {/* Condensed digit cells (decorative mirror of the real input above) */}
        <div
          aria-hidden="true"
          className="pointer-events-none flex flex-wrap items-center gap-1 select-none"
        >
          {cells.length === 0 ? (
            <span className="font-condensed text-28 font-semibold tracking-tight text-slate/60">
              {lastReadingKm.toLocaleString("en-IN")}
            </span>
          ) : (
            cells.map((token, idx) =>
              token.kind === "sep" ? (
                <span
                  key={`sep-${idx}`}
                  className="font-condensed text-28 font-semibold text-slate px-0.5"
                >
                  {token.char}
                </span>
              ) : (
                <span
                  key={`d-${idx}`}
                  className="inline-flex h-10 min-w-[26px] items-center justify-center rounded-input border border-rule bg-chalk px-1.5 font-condensed text-28 font-semibold tabular-nums text-ink"
                >
                  {token.char}
                </span>
              ),
            )
          )}
        </div>

        <span
          aria-hidden="true"
          className="pointer-events-none pl-2 font-condensed text-16 font-medium text-slate"
        >
          km
        </span>
      </div>

      <p
        id={statusId}
        role={errorMessage ? "alert" : "status"}
        className={cn(
          "min-h-[20px] text-13 leading-normal",
          errorMessage ? "font-medium text-brake" : "text-slate",
        )}
      >
        {errorMessage ??
          (value !== null && range.valid
            ? `Distance from last reading: ${(value - lastReadingKm).toLocaleString("en-IN")} km`
            : "Tap to enter whole kilometres.")}
      </p>
    </div>
  );
}
