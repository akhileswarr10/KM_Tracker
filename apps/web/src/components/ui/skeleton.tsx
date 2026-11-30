import { cn } from "@/lib/utils";

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("animate-pulse rounded-panel bg-slate/15", className)}
      {...props}
    />
  );
}

export { Skeleton };
