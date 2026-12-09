/** Chip of the public profile headers (player and team share the same look). */
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function ProfileTag({
  children,
  tone = "muted",
  ...rest
}: { children: ReactNode; tone?: "brand" | "muted" } & Record<`data-${string}`, unknown>) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium",
        tone === "brand"
          ? "border-primary/35 bg-primary/10 text-primary"
          : "border-border bg-background/60 text-muted-foreground",
      )}
      {...rest}
    >
      {children}
    </span>
  );
}
