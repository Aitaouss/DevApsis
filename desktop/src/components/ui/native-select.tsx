import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "cn";

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <span className="relative inline-grid min-w-0">
      <select
        className={cn(
          "h-8 w-full min-w-0 appearance-none rounded-control border border-input bg-background pr-7 pl-2.5 text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 dark:bg-input/30",
          className,
        )}
        {...props}
      />
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
    </span>
  );
}
