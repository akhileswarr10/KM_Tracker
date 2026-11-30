import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const statusTagVariants = cva(
  "inline-flex items-center gap-1.5 rounded-button px-2.5 py-1 text-13 font-medium border leading-none tracking-normal tabular-nums select-none",
  {
    variants: {
      variant: {
        verified: "bg-sheet text-signboard border-signboard/40",
        unverified: "bg-milestone text-ink border-milestone font-semibold",
        pending: "bg-sheet text-slate border-rule",
        error: "bg-sheet text-brake border-brake/40",
      },
    },
    defaultVariants: {
      variant: "pending",
    },
  },
);

const dotVariants = cva("h-1.5 w-1.5 rounded-dot shrink-0", {
  variants: {
    variant: {
      verified: "bg-signboard",
      unverified: "bg-ink",
      pending: "bg-slate",
      error: "bg-brake",
    },
  },
  defaultVariants: {
    variant: "pending",
  },
});

export interface StatusTagProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof statusTagVariants> {
  showDot?: boolean;
}

export function StatusTag({
  className,
  variant = "pending",
  showDot = true,
  children,
  ...props
}: StatusTagProps) {
  const content =
    children ??
    (variant === "verified"
      ? "Verified"
      : variant === "unverified"
        ? "Unverified"
        : variant === "error"
          ? "Error"
          : "Pending");

  return (
    <span
      className={cn(statusTagVariants({ variant, className }))}
      {...props}
    >
      {showDot && (
        <span
          className={cn(dotVariants({ variant }))}
          aria-hidden="true"
        />
      )}
      <span>{content}</span>
    </span>
  );
}
