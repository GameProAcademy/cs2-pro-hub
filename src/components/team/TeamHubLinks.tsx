/**
 * CS2 PRO TIMES (T16) — shortcuts to every team area on the team home. The sidebar lists 13
 * team sections; on a phone they sit in a short scroll inside the drawer, so the team home
 * offers the same destinations as large touch targets. Labels and order come from the
 * navigation config, so the two never drift apart.
 */
import { Link } from "@tanstack/react-router";

import { navAreas } from "@/config/navigation";
import { useT } from "@/i18n";

export function TeamHubLinks() {
  const t = useT();
  const sections = (navAreas.find((a) => a.id === "team")?.sections ?? []).filter(
    (s) => s.to !== "/team",
  );
  return (
    <nav aria-label={t("team.nav.area")} data-team-hub-links>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {sections.map((s) => (
          <li key={s.to}>
            <Link
              to={s.to}
              className="flex min-h-11 items-center rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              {t(s.labelKey)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
