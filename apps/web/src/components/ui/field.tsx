import * as React from "react";
import { Label } from "./label";
import { cn } from "@/lib/utils";

export interface FieldProps extends React.HTMLAttributes<HTMLDivElement> {
  id?: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}

export function Field({
  id: explicitId,
  label,
  hint,
  error,
  required = false,
  className,
  children,
  ...props
}: FieldProps) {
  const generatedId = React.useId();
  const id = explicitId ?? generatedId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;

  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  const childProps: Record<string, unknown> = { id };
  if (describedBy !== undefined) {
    childProps["aria-describedby"] = describedBy;
  }
  if (error !== undefined) {
    childProps["aria-invalid"] = true;
  }

  return (
    <div className={cn("flex flex-col gap-1.5 text-left", className)} {...props}>
      <div className="flex items-center justify-between">
        <Label htmlFor={id} className="text-14 font-medium text-ink">
          {label}
          {required && (
            <span className="text-brake ml-1" aria-hidden="true">
              *
            </span>
          )}
        </Label>
      </div>

      <div className="relative">
        {React.isValidElement(children)
          ? React.cloneElement(
              children as React.ReactElement<Record<string, unknown>>,
              childProps,
            )
          : children}
      </div>

      {hint && (
        <p id={hintId} className="text-13 text-slate leading-normal">
          {hint}
        </p>
      )}

      {error && (
        <p id={errorId} role="alert" className="text-13 font-medium text-brake leading-normal">
          {error}
        </p>
      )}
    </div>
  );
}
