import * as React from "react";
import { cn } from "@/lib/utils";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex min-h-[44px] w-full rounded-input border border-rule bg-sheet px-3 py-2 text-16 text-ink placeholder:text-slate transition-colors focus-visible:outline-2 focus-visible:outline-signboard focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40 tabular-nums",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
