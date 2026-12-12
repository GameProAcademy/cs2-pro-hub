/**
 * UX 1.1 — the CS2 "HUD" card language shared by the team cards (scout players, tryouts,
 * applications, Buscar Times): a card with a lime edge (its strength can follow a value), a corner
 * bracket, a photo with a badge, labelled sections and HUD stat tiles. Every card is a size
 * container (`@container`), so its inner layout follows the card's own width — the same card works
 * in one column on a phone and two columns on a desktop.
 */
import type { ReactNode } from "react";

import { UserAvatar } from "@/components/common/UserAvatar";
import { cn } from "@/lib/utils";

export function HudCard({
  edge = 0.6,
  className,
  children,
  attrs,
}: {
  /** 0–1: opacity of the lime edge (e.g. the affinity). */
  edge?: number;
  className?: string;
  children: ReactNode;
  /** data-* attributes for tests and measurements. */
  attrs?: Record<string, string | undefined>;
}) {
  return (
    <li
      className={cn(
        "@container group/card relative min-w-0 overflow-hidden rounded-xl border border-border bg-card bg-[linear-gradient(135deg,color-mix(in_oklch,var(--primary)_7%,transparent),transparent_42%)] transition-colors hover:border-primary/40",
        className,
      )}
      {...attrs}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-1 bg-primary"
        style={{ opacity: Math.max(0.2, Math.min(1, edge)) }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute right-2 top-2 size-6 rounded-tr-md border-r-2 border-t-2 border-primary/50"
      />
      {children}
    </li>
  );
}

/** Photo (always shown; the GamePro symbol when there is none) with an optional badge under it. */
export function HudPhoto({
  src,
  name,
  badge,
  size = 64,
  square = false,
}: {
  src: string | null | undefined;
  name: string;
  badge?: string | null;
  size?: number;
  /** Teams use a rounded square (a logo), players a circle (a photo). */
  square?: boolean;
}) {
  return (
    <div className="relative shrink-0" data-hud-photo>
      {square ? (
        <span
          className="flex items-center justify-center overflow-hidden rounded-xl border border-border bg-background ring-2 ring-primary/40 ring-offset-2 ring-offset-card"
          style={{ width: size, height: size }}
        >
          {src ? (
            <img src={src} alt={name} className="size-full object-cover" />
          ) : (
            <UserAvatar source={null} name={name} size={size - 8} className="border-0" />
          )}
        </span>
      ) : (
        <UserAvatar
          source={src ?? null}
          name={name}
          size={size}
          className="ring-2 ring-primary/40 ring-offset-2 ring-offset-card"
        />
      )}
      {badge ? (
        <span
          className="absolute -bottom-2 left-1/2 max-w-[7rem] -translate-x-1/2 truncate rounded border border-primary/60 bg-card px-1.5 font-mono text-xs font-bold uppercase leading-5 tracking-wide text-primary"
          data-hud-badge
        >
          {badge}
        </span>
      ) : null}
    </div>
  );
}

/** A HUD stat tile (score / affinity / openings). */
export function StatTile({
  label,
  value,
  meter,
  accent = false,
  dataAttr,
}: {
  label: string;
  value: string;
  /** 0–100: draws a lime bar under the value. */
  meter?: number | null;
  accent?: boolean;
  dataAttr?: Record<string, string>;
}) {
  return (
    <div
      className={cn(
        "relative min-w-0 overflow-hidden rounded-lg border px-3 py-2",
        accent ? "border-primary/50 bg-primary/10" : "border-border bg-background/40",
      )}
      {...dataAttr}
    >
      <span className="block truncate font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "block truncate font-display text-2xl font-bold leading-tight tabular-nums",
          accent ? "text-primary" : "text-foreground",
        )}
      >
        {value}
      </span>
      {meter !== undefined ? (
        <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-border">
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${Math.max(0, Math.min(100, meter ?? 0))}%` }}
          />
        </span>
      ) : null}
    </div>
  );
}

export function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}
