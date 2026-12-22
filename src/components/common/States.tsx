import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

export function EmptyState({
  title,
  description,
  action,
  icon,
  media,
  className,
}: {
  title: string;
  description?: string | undefined;
  action?: ReactNode;
  icon?: ReactNode;
  /** Replaces the whole icon tile (e.g. a clickable one). */
  media?: ReactNode;
  className?: string | undefined;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-dashed border-border px-6 py-12 text-center",
        className,
      )}
    >
      {media ? (
        <div className="mb-4">{media}</div>
      ) : (
        <div className="mb-4 flex size-11 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
          {icon ?? <Inbox className="size-5" aria-hidden />}
        </div>
      )}
      <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{title}</h3>
      {description ? (
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/**
 * VGLX: loading is a skeleton shaped like the content (heading, three tiles, a wide panel), so
 * the page does not jump when the data lands. `compact` keeps the small spinner for inline spots.
 * It never shows numbers and never stays up after an error (callers render ErrorState then).
 */
export function LoadingState({
  label,
  className,
  variant = "skeleton",
}: {
  label?: string | undefined;
  className?: string | undefined;
  variant?: "skeleton" | "compact";
}) {
  const t = useT();
  const text = label ?? t("common.loading");
  if (variant === "compact")
    return (
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "flex flex-col items-center justify-center gap-3 rounded-lg border border-border px-6 py-12",
          className,
        )}
      >
        <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
        <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
          {text}
        </p>
      </div>
    );
  const block = "animate-pulse rounded-md bg-secondary/70 motion-reduce:animate-none";
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn("space-y-3 rounded-lg border border-border p-4 sm:p-5", className)}
      data-skeleton
    >
      <span className="sr-only">{text}</span>
      <div aria-hidden className="flex items-center gap-3">
        <span className={cn(block, "size-8 shrink-0")} />
        <span className={cn(block, "h-4 w-40 max-w-[50%]")} />
      </div>
      <div aria-hidden className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-2 rounded-md border border-border/60 p-3">
            <span className={cn(block, "block h-3 w-1/2")} />
            <span className={cn(block, "block h-7 w-2/3")} />
          </div>
        ))}
      </div>
      <span aria-hidden className={cn(block, "block h-24 w-full")} />
      <p
        className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground"
        aria-hidden
      >
        {text}
      </p>
    </div>
  );
}

export function ErrorState({
  title,
  description,
  onRetry,
  className,
}: {
  title?: string | undefined;
  description?: string | undefined;
  onRetry?: (() => void) | undefined;
  className?: string | undefined;
}) {
  const t = useT();
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-destructive/30 bg-destructive/5 px-6 py-12 text-center",
        className,
      )}
    >
      <AlertTriangle className="mb-4 size-5 text-destructive" aria-hidden />
      <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">
        {title ?? t("common.errorTitle")}
      </h3>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
        {description ?? t("common.errorDescription")}
      </p>
      {onRetry ? (
        <Button variant="outline" className="mt-5" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      ) : null}
    </div>
  );
}
