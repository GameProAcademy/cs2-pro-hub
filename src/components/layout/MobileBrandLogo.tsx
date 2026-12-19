/**
 * NAV 1.0 §4.5 — the official CS2 INSIGHTS symbol in the mobile header, in place of the page title.
 * A link to the Dashboard. It plays the logo entrance (180 ms delay, ≈1.1 s) when the ROUTE changes — the
 * animated element is keyed by the pathname, so plain re-renders never restart it — and not at
 * all with prefers-reduced-motion (see `.nav1-logo-enter` in styles.css).
 */
import { Link } from "@tanstack/react-router";

import gameproSymbol from "@/assets/gamepro-symbol.png";
import { useLogoRouteKey } from "@/components/layout/Brand";
import { useT } from "@/i18n";

export function MobileBrandLogo() {
  const t = useT();
  const pathname = useLogoRouteKey();
  return (
    <Link
      to="/dashboard"
      aria-label={t("nav1.logo.home")}
      className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-elevated outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
      data-mobile-logo
    >
      <img
        key={pathname}
        src={gameproSymbol}
        alt=""
        width={26}
        height={26}
        className="nav1-logo-enter size-[26px] object-contain"
        data-logo-route={pathname}
      />
    </Link>
  );
}
