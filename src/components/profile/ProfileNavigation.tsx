/**
 * Profile Experience 2.0 — the five areas under the hero. Tabs (roving focus, arrows, Home/End;
 * Enter or Space opens). From `sm` the full names; on phones the five areas stay visible at once
 * with an icon and a one-word name, so none hides behind a sideways scroll.
 */
import { Eye, Gamepad2, LayoutDashboard, Link2, ShieldCheck, type LucideIcon } from "lucide-react";

import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useT } from "@/i18n";
import {
  PROFILE_TABS,
  profileTabKey,
  profileTabShortKey,
  type ProfileTab,
} from "@/lib/profile/profileTabs";

const ICON: Record<ProfileTab, LucideIcon> = {
  overview: LayoutDashboard,
  competitive: Gamepad2,
  accounts: Link2,
  privacy: Eye,
  security: ShieldCheck,
};

export function ProfileNavigation({ unsaved = false }: { unsaved?: boolean }) {
  const t = useT();
  return (
    <TabsList
      aria-label={t("pf2.nav.label")}
      className="surface-panel sticky top-16 z-10 grid h-auto w-full grid-cols-5 gap-0.5 rounded-xl border border-border p-0.5 sm:gap-1 sm:p-1 lg:static"
      data-profile-nav
    >
      {PROFILE_TABS.map((tab) => {
        const Icon = ICON[tab];
        const dot = unsaved && tab === "competitive";
        return (
          <TabsTrigger
            key={tab}
            value={tab}
            aria-label={dot ? `${t(profileTabKey(tab))} — ${t("pf2.nav.unsaved")}` : undefined}
            className="group relative min-h-14 min-w-0 flex-col gap-1 rounded-lg px-0 py-2 text-muted-foreground hover:bg-elevated hover:text-foreground data-[state=active]:bg-primary/10 data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-none md:min-h-12 md:flex-row md:gap-2 md:px-2"
            data-profile-tab={tab}
          >
            <span className="relative">
              <Icon className="size-[1.125rem] shrink-0" aria-hidden />
              {dot ? (
                <span
                  aria-hidden
                  className="absolute -right-1.5 -top-1 size-2 rounded-full bg-warning ring-2 ring-background"
                  data-profile-unsaved-dot
                />
              ) : null}
            </span>
            <span className="text-[clamp(0.625rem,3vw,0.75rem)] leading-tight tracking-tight md:hidden">
              {t(profileTabShortKey(tab))}
            </span>
            <span className="hidden whitespace-normal text-center text-sm leading-tight md:inline">
              {t(profileTabKey(tab))}
            </span>
            <span
              aria-hidden
              className="absolute inset-x-3 bottom-0 h-0.5 origin-center scale-x-0 rounded-full bg-primary transition-transform duration-200 group-data-[state=active]:scale-x-100 motion-reduce:transition-none"
            />
          </TabsTrigger>
        );
      })}
    </TabsList>
  );
}
