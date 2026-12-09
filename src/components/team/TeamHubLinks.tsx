/**
 * CS2 PRO TIMES (T16) — shortcuts to every team area on the team home. The sidebar lists 13
 * team sections; on a phone they sit in a short scroll inside the drawer, so the team home
 * offers the same destinations as large touch targets. The list is the menu's own
 * (`useTeamNav`), so the two never drift apart.
 */
import { Link } from "@tanstack/react-router";

import { useTeamNav } from "@/components/team/useTeamNav";
import { useT } from "@/i18n";

export function TeamHubLinks() {
  const t = useT();
  // Same authorized list as the menu (teamNav.ts): members only see what they may open.
  const sections = useTeamNav(true).items.filter((s) => s.to !== "/team");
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
