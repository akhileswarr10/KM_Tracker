import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-button text-15 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-signboard focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-40 min-h-[44px] cursor-pointer",
  {
    variants: {
      variant: {
        primary: "bg-signboard text-sheet hover:bg-signboard/90 active:bg-signboard/95",
        secondary: "bg-sheet text-ink border border-rule hover:bg-chalk active:bg-chalk/80",
        destructive: "bg-brake text-sheet hover:bg-brake/90 active:bg-brake/95",
        ghost: "bg-transparent text-ink hover:bg-chalk active:bg-chalk/80",
        link: "text-signboard underline-offset-4 hover:underline p-0 min-h-0 h-auto",
      },
      size: {
        default: "px-4 py-2.5",
        sm: "px-3 py-1.5 min-h-[36px] text-14",
        lg: "px-6 py-3 min-h-[48px] text-16",
        icon: "h-11 w-11 p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
