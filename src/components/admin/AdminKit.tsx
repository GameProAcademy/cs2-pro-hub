/**
 * VGL Admin 1.0 — the administration's design system (presentation only).
 *
 * Built on the product's VGL tokens (surface-panel, vgl-grid, primary / context / success /
 * warning / destructive) so the Command Center reads as the same product with its own role:
 *  - colour is a STATE signal (success / warning / destructive / context), never decoration;
 *  - every state also carries text or an icon, never colour alone (WCAG 1.4.1);
 *  - "unknown" is its own state: nothing turns green without evidence.
 */
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, CheckCircle2, CircleDashed, XCircle } from "lucide-react";
import type { ReactNode } from "react";

import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

import type { AdminEnv } from "./adminNav";

export type Health = "ok" | "warn" | "fail" | "unknown";

const HEALTH_TONE: Record<Health, string> = {
  ok: "text-success",
  warn: "text-warning",
  fail: "text-destructive",
  unknown: "text-muted-foreground",
};
const HEALTH_RING: Record<Health, string> = {
  ok: "border-success/35 bg-success/10",
  warn: "border-warning/40 bg-warning/10",
  fail: "border-destructive/45 bg-destructive/10",
  unknown: "border-border bg-secondary/60",
};
const HEALTH_ICON: Record<Health, LucideIcon> = {
  ok: CheckCircle2,
  warn: AlertTriangle,
  fail: XCircle,
  unknown: CircleDashed,
};

/** Worst state wins; an unknown input keeps the result from ever being "ok". */
export function worstHealth(states: Health[]): Health {
  if (states.includes("fail")) return "fail";
  if (states.includes("warn")) return "warn";
  if (states.includes("unknown") || states.length === 0) return "unknown";
  return "ok";
}

export function HealthPill({
  health,
  label,
  className,
}: {
  health: Health;
  label: string;
  className?: string;
}) {
  const Icon = HEALTH_ICON[health];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-xs uppercase tracking-wider",
        HEALTH_RING[health],
        HEALTH_TONE[health],
        className,
      )}
      data-health={health}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {label}
    </span>
  );
}

/** Live dot: pulses only for real activity (processing now) and respects reduced motion. */
export function StatusDot({
  health,
  pulse = false,
}: {
  health: Health;
  pulse?: boolean | undefined;
}) {
  return (
    <span className="relative inline-flex size-2.5 shrink-0" aria-hidden>
      {pulse ? (
        <span
          className={cn(
            "absolute inset-0 animate-ping rounded-full opacity-60 motion-reduce:animate-none",
            health === "ok" ? "bg-success" : health === "warn" ? "bg-warning" : "bg-context",
          )}
        />
      ) : null}
      <span
        className={cn(
          "relative inline-flex size-2.5 rounded-full",
          health === "ok"
            ? "bg-success"
            : health === "warn"
              ? "bg-warning"
              : health === "fail"
                ? "bg-destructive"
                : "bg-muted-foreground/50",
        )}
      />
    </span>
  );
}

const ENV_STYLE: Record<AdminEnv, string> = {
  prod: "border-primary/35 text-primary",
  diagnostic: "border-context/40 text-context",
  staging: "border-warning/45 text-warning",
  lab: "border-border-strong text-muted-foreground",
};

export function EnvBadge({ env, className }: { env: AdminEnv; className?: string }) {
  const t = useT();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm border bg-background/60 px-1.5 py-px font-mono text-[0.75rem] uppercase leading-4 tracking-wider",
        ENV_STYLE[env],
        className,
      )}
      data-admin-env={env}
    >
      {t(`adminx.env.${env}`)}
    </span>
  );
}

/** Panel: the one card surface of the administration. */
export function AdminPanel({
  title,
  icon: Icon,
  actions,
  children,
  className,
  bodyClassName,
  ...rest
}: {
  title?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
} & Omit<React.HTMLAttributes<HTMLElement>, "title">) {
  return (
    <section
      className={cn(
        "surface-panel relative overflow-hidden rounded-xl border border-border shadow-[var(--shadow-card)]",
        className,
      )}
      {...rest}
    >
      {title ? (
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5">
          <h2 className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {Icon ? <Icon className="size-4 text-primary" aria-hidden /> : null}
            {title}
          </h2>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

/** KPI tile: one real number, its label and (optionally) what it is measured against. */
export function KpiTile({
  label,
  value,
  icon: Icon,
  hint,
  tone = "primary",
}: {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
  hint?: ReactNode;
  tone?: "primary" | "context" | "success" | "warning" | "destructive" | "neutral";
}) {
  const bar = {
    primary: "bg-primary/70",
    context: "bg-context/70",
    success: "bg-success/70",
    warning: "bg-warning/80",
    destructive: "bg-destructive/80",
    neutral: "bg-border-strong",
  }[tone];
  const ink = {
    primary: "text-primary",
    context: "text-context",
    success: "text-success",
    warning: "text-warning",
    destructive: "text-destructive",
    neutral: "text-muted-foreground",
  }[tone];
  return (
    <div
      className="surface-panel group relative h-full overflow-hidden rounded-xl border border-border p-4 transition-[border-color,transform] duration-200 hover:border-border-strong motion-safe:hover:-translate-y-px"
      data-admin-stat
    >
      <span aria-hidden className={cn("absolute inset-x-0 top-0 h-0.5", bar)} />
      <p className="flex items-start gap-2 font-mono text-xs uppercase leading-snug tracking-[0.04em] text-muted-foreground sm:tracking-[0.12em]">
        {Icon ? <Icon className={cn("mt-px size-4 shrink-0", ink)} aria-hidden /> : null}
        <span className="min-w-0 break-words">{label}</span>
      </p>
      <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-foreground">
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Skeleton block used while a panel loads (no spinner walls). */
export function AdminSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "animate-pulse rounded-lg bg-secondary/70 motion-reduce:animate-none",
        className,
      )}
    />
  );
}
