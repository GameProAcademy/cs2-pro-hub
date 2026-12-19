import { Link, useRouterState } from "@tanstack/react-router";

import gameproSymbol from "@/assets/gamepro-symbol.png";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

/**
 * The key that restarts the logo entrance: the PATHNAME only. A real route change (links, SPA
 * navigation, back/forward) changes it; a reload mounts the logo again; language switches,
 * search params and other re-renders do not (Advanced Defense UX §1.5).
 */
export function useLogoRouteKey(): string {
  return useRouterState({ select: (s) => s.location.pathname });
}

/**
 * Product brand: GamePro symbol + "CS2" (primary) / "INSIGHTS" (descriptor), read as "CS2 INSIGHTS",
 * the official name since 2026-12-19 (before: "CS2 PRO" / "INSIGHTS"; PX 2.0 descriptor was
 * "AI COACH" — same 8 monospace characters, so the lockup keeps its exact width and height).
 * Brand words are intentionally never translated.
 */
export function Brand({
  className,
  compact = false,
  to = "/dashboard",
  animated = false,
  ...rest
}: {
  className?: string | undefined;
  compact?: boolean | undefined;
  /** Where the brand links to. It is itself a link: never wrap it in another <a> (React #418). */
  to?: "/dashboard" | "/" | "/setup" | "/admin";
  /** Play the logo entrance on every route change (app sidebar). */
  animated?: boolean | undefined;
  /** data-* attributes for tests / tutorials. */
  [data: `data-${string}`]: unknown;
}) {
  const t = useT();
  return (
    <Link
      {...rest}
      to={to}
      className={cn("group flex items-center gap-3", className)}
      aria-label={t("brand.ariaLabel")}
    >
      <span className="relative flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-elevated shadow-[var(--shadow-card)] transition-colors group-hover:border-primary/40">
        {animated ? (
          <RouteAnimatedSymbol />
        ) : (
          <img
            src={gameproSymbol}
            alt="GamePro"
            width={28}
            height={28}
            className="size-7 object-contain"
          />
        )}
      </span>
      {!compact ? (
        <span className="whitespace-nowrap leading-none">
          <span className="block font-display text-base font-bold uppercase tracking-[0.14em] text-foreground">
            CS2
          </span>
          <span className="-mt-px block font-mono text-xs uppercase leading-none tracking-[0.24em] text-primary">
            INSIGHTS
          </span>
        </span>
      ) : null}
    </Link>
  );
}

/** The symbol keyed by the pathname: remounting it replays `.nav1-logo-enter`. */
function RouteAnimatedSymbol() {
  const routeKey = useLogoRouteKey();
  return (
    <img
      key={routeKey}
      src={gameproSymbol}
      alt="GamePro"
      width={28}
      height={28}
      className="nav1-logo-enter size-7 object-contain"
      data-logo-route={routeKey}
    />
  );
}
