import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  LifeBuoy,
  LogOut,
  Menu,
  Shield,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";

import { CoachFab } from "@/components/coach/CoachFab";
import { DirectImportBridge } from "@/components/integrations/DirectImportBridge";
import { RouteTransitionBar } from "@/components/common/AppLoaders";
import { LanguageSelector } from "@/components/common/LanguageSelector";
import { Brand } from "@/components/layout/Brand";
import { MobileBrandLogo } from "@/components/layout/MobileBrandLogo";
import { DesktopNavSearch, MobileNavSearch } from "@/components/layout/NavSearch";
import { PendingActionsBadge } from "@/components/pipeline/PendingActionsBanner";
import { UserAvatar } from "@/components/common/UserAvatar";
import { ConnectedAccountsButton } from "@/components/integrations/ConnectedAccountsSummary";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DEMO_DATA } from "@/config/app";
import { NotificationBell } from "@/components/notifications/NotificationComponents";
import {
  activeSectionOf,
  areaOf,
  isOnPath,
  navAreas,
  navItems,
  uploadNavItem,
} from "@/config/navigation";
import { useStartPanelRedirect } from "@/components/team/useStartPanelRedirect";
import { useTeamNav } from "@/components/team/useTeamNav";
import {
  NAV_CATEGORIES,
  TEAM_GROUPS,
  categoryAreas,
  groupTeamItems,
  teamGroupOf,
  type TeamGroupId,
} from "@/config/navCatalog";
import type { NavArea, NavItem } from "@/config/navigation";
import { usePlayerProfile } from "@/hooks/usePlayerProfile";
import { canonicalNick } from "@/lib/playerNick";
import { useT } from "@/i18n";
import { useAdminSession } from "@/hooks/useAdminSession";
import { useAccount } from "@/hooks/useAccount";
import { signOutEverywhere } from "@/lib/auth";
import { fill } from "@/lib/format";
import { ACTIVATION_QUERY_KEY, getActivationState } from "@/lib/onboarding.functions";
import { cn } from "@/lib/utils";
import { InstallAppButton, InstallInvite } from "@/components/pwa/InstallApp";

/** Pages with a message composer at the bottom: the PWA banner would cover it (production 2026-12-10). */
const COMPOSER_PAGES = ["/coach", "/team/coach"];

/** VGL 5.0 — the visual language of "you are here": surface, side bar, weight and colour. */
const ACTIVE_ITEM =
  "relative border-primary/30 bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-[inset_3px_0_0_0_var(--primary)] [&_svg]:text-primary";

/* ---- NAV 1.0: small client stores (survive route changes; never security-relevant) ---- */
function storageStore<T>(
  key: string,
  parse: (raw: string | null) => T,
  serialize: (v: T) => string,
) {
  let value: T | null = null;
  const listeners = new Set<() => void>();
  const get = (): T => {
    if (value === null) {
      let raw: string | null = null;
      try {
        raw = globalThis.localStorage?.getItem(key) ?? null;
      } catch {
        raw = null;
      }
      value = parse(raw);
    }
    return value;
  };
  return {
    get,
    set(next: T) {
      value = next;
      try {
        globalThis.localStorage?.setItem(key, serialize(next));
      } catch {
        /* private mode: kept for this page load */
      }
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

/** Desktop sidebar: expanded (default) or compact (icons + tooltips). */
const compactStore = storageStore(
  "cs2pro.nav.compact",
  (raw) => raw === "1",
  (v) => (v ? "1" : "0"),
);
function useCompactSidebar(): [boolean, (v: boolean) => void] {
  const v = useSyncExternalStore(compactStore.subscribe, compactStore.get, () => false);
  return [v, compactStore.set];
}

const TEAM_GROUP_IDS: readonly unknown[] = TEAM_GROUPS.map((g) => g.id);
const NO_GROUPS: TeamGroupId[] = [];
/** Times groups the user opened by hand (the active group is always open). */
const teamGroupsStore = storageStore<TeamGroupId[]>(
  "cs2pro.nav.teamGroups",
  (raw) => {
    try {
      const v = JSON.parse(raw ?? "[]");
      return Array.isArray(v) ? (v.filter((x) => TEAM_GROUP_IDS.includes(x)) as TeamGroupId[]) : [];
    } catch {
      return [];
    }
  },
  (v) => JSON.stringify(v),
);

function SectionLink({
  sec,
  on,
  onNavigate,
}: {
  sec: NavItem;
  on: boolean;
  onNavigate?: (() => void) | undefined;
}) {
  const t = useT();
  return (
    <li>
      <Link
        to={sec.to}
        onClick={onNavigate}
        aria-current={on ? "page" : undefined}
        data-nav-section={sec.to}
        data-tutorial-id={`nav-section-${sec.to.slice(1)}`}
        data-nav-section-active={on || undefined}
        className={cn(
          "relative flex min-h-9 items-center gap-2 rounded px-2 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          on &&
            "font-semibold text-foreground before:absolute before:-left-[9px] before:top-1.5 before:h-6 before:w-0.5 before:rounded-full before:bg-primary",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rotate-45 rounded-[1px]",
            on ? "bg-primary" : "bg-transparent",
          )}
        />
        {t(sec.labelKey)}
      </Link>
    </li>
  );
}

/**
 * NAV 1.0 §4.2 — Times as five collapsible groups (only the features the server authorized;
 * empty groups disappear). Without a team, the contextual player list stays flat.
 */
function TeamSections({
  items,
  section,
  onNavigate,
  workspace = false,
}: {
  items: NavItem[];
  section: string | null;
  onNavigate?: (() => void) | undefined;
  /** PX 2.0: inside the team workspace every group is listed open, without the indent. */
  workspace?: boolean;
}) {
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const opened = useSyncExternalStore(
    teamGroupsStore.subscribe,
    teamGroupsStore.get,
    () => NO_GROUPS,
  );
  const activeGroup = teamGroupOf(pathname);
  const { groups, loose } = groupTeamItems(items);
  return (
    <div
      className={cn(
        "space-y-1",
        workspace ? "pl-3" : "mb-1 ml-7 mt-1 border-l border-sidebar-border pl-2",
      )}
      data-team-nav={workspace ? "workspace" : ""}
    >
      {loose.length ? (
        <ul className="space-y-0.5">
          {loose.map((sec) => (
            <SectionLink key={sec.to} sec={sec} on={section === sec.to} onNavigate={onNavigate} />
          ))}
        </ul>
      ) : null}
      {groups.map((g) => {
        const open = workspace || g.id === activeGroup || opened.includes(g.id);
        const listId = `team-group-${g.id}`;
        return (
          <div key={g.id} data-team-group={g.id} data-team-group-open={open || undefined}>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={listId}
              aria-label={fill(t("nav1.team.toggle"), { group: t(g.labelKey) })}
              onClick={() =>
                teamGroupsStore.set(
                  opened.includes(g.id) ? opened.filter((x) => x !== g.id) : [...opened, g.id],
                )
              }
              disabled={workspace || g.id === activeGroup}
              className="flex min-h-8 w-full items-center gap-2 rounded px-2 text-left font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground/80 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:text-muted-foreground/80"
            >
              <span className="text-primary/80">{g.index}</span>
              {/* PX 2.0: the workspace never cuts a group name (e.g. "Elenco e recrutamento"). */}
              <span
                className={cn(
                  "min-w-0 flex-1",
                  workspace ? "whitespace-normal py-1 leading-tight" : "truncate",
                )}
              >
                {t(g.labelKey)}
              </span>
              <ChevronDown
                className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-180")}
                aria-hidden
              />
            </button>
            {open ? (
              <ul id={listId} className="space-y-0.5">
                {g.items.map((sec) => (
                  <SectionLink
                    key={sec.to}
                    sec={sec}
                    on={section === sec.to}
                    onNavigate={onNavigate}
                  />
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function AreaLink({
  area,
  compact,
  onNavigate,
}: {
  area: NavArea;
  compact: boolean;
  onNavigate?: (() => void) | undefined;
}) {
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const isActive = areaOf(pathname)?.id === area.id;
  // With sections, the current PAGE is the section; the area is its open parent.
  const areaCurrent = isActive ? (area.sections ? "true" : "page") : undefined;
  const link = (
    <Link
      to={area.to}
      data-tutorial-id={`nav-${area.id}`}
      onClick={onNavigate}
      aria-current={areaCurrent}
      aria-label={compact ? t(area.labelKey) : undefined}
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-md border border-transparent px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        compact && "justify-center px-0",
        isActive && ACTIVE_ITEM,
      )}
    >
      <area.icon className="size-4 shrink-0" aria-hidden />
      {compact ? null : <span className="truncate">{t(area.labelKey)}</span>}
    </Link>
  );
  if (!compact) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{t(area.labelKey)}</TooltipContent>
    </Tooltip>
  );
}

/**
 * PX 2.0 — Times workspace: for a MEMBER of a team (server state from `getMyTeamState`, never a
 * client flag or preference), the team menu replaces the player menu while a Times page is open.
 * "Voltar" returns to the player dashboard; the mini-card opens the team dashboard; the five
 * groups list exactly the server-authorized destinations. Same width (no layout shift); the
 * entrance animation is skipped under prefers-reduced-motion.
 */
function TeamWorkspace({
  team,
  items,
  section,
  onNavigate,
}: {
  team: { name: string; tag: string | null; status: string; logoUrl: string | null };
  items: NavItem[];
  section: string | null;
  onNavigate?: (() => void) | undefined;
}) {
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const onDashboard = pathname === "/team";
  const active = team.status === "active";
  const initials =
    (team.tag || team.name)
      .replace(/[^\p{L}\p{N}]/gu, "")
      .slice(0, 3)
      .toUpperCase() || "?";
  return (
    <nav
      className="px2-team-enter space-y-3"
      aria-label={t("px2.team.workspace")}
      data-team-workspace
    >
      <Link
        to="/dashboard"
        onClick={onNavigate}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        data-team-workspace-back
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("px2.team.back")}
      </Link>
      <Link
        to="/team"
        onClick={onNavigate}
        aria-current={onDashboard ? "page" : undefined}
        aria-label={`${t("px2.team.openDashboard")}: ${team.name}`}
        title={team.name}
        className={cn(
          "flex items-center gap-3 rounded-md border border-sidebar-border bg-sidebar-accent/40 p-2 transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          onDashboard && "border-primary/50 shadow-[inset_3px_0_0_0_var(--primary)]",
        )}
        data-team-workspace-card
      >
        <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-elevated">
          {team.logoUrl ? (
            <img
              src={team.logoUrl}
              alt=""
              width={40}
              height={40}
              className="size-full object-cover"
              data-team-logo="official"
            />
          ) : (
            <span
              className="font-display text-xs font-bold tracking-wider text-primary"
              data-team-logo="fallback"
              aria-hidden
            >
              {initials}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">{team.name}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span
              aria-hidden
              className={cn("size-1.5 rounded-full", active ? "bg-success" : "bg-warning")}
            />
            {t(active ? "px2.team.active" : "px2.team.suspended")}
            {team.tag ? <span className="truncate font-mono">· {team.tag}</span> : null}
          </span>
        </span>
      </Link>
      <TeamSections items={items} section={section} onNavigate={onNavigate} workspace />
    </nav>
  );
}

function NavLinks({
  onNavigate,
  compact = false,
}: {
  onNavigate?: (() => void) | undefined;
  compact?: boolean;
}) {
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const active = areaOf(pathname);
  const section = activeSectionOf(pathname);
  // Times shows only the sections the server authorizes for this user (player vs member).
  const teamNav = useTeamNav(active?.id === "team");
  const workspaceTeam =
    !compact && active?.id === "team" && teamNav.mode === "member" ? teamNav.state?.team : null;
  if (workspaceTeam)
    return (
      <TeamWorkspace
        key={workspaceTeam.id}
        team={workspaceTeam}
        items={teamNav.items}
        section={section}
        onNavigate={onNavigate}
      />
    );
  return (
    <nav className="space-y-4" aria-label={t("nav.mainLabel")}>
      {NAV_CATEGORIES.filter((c) => c.areas.length > 0).map((category) => (
        <div key={category.id} data-nav-category={category.id}>
          {compact ? null : (
            <p className="mb-1.5 px-3 font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground/70">
              {t(category.labelKey)}
            </p>
          )}
          <div className="space-y-1">
            {categoryAreas(category).map((area) => {
              const isActive = active?.id === area.id;
              return (
                <div key={area.id} data-nav-area={area.id} data-nav-active={isActive || undefined}>
                  <AreaLink area={area} compact={compact} onNavigate={onNavigate} />
                  {isActive && area.sections && !compact ? (
                    area.id === "team" ? (
                      <TeamSections
                        items={teamNav.items}
                        section={section}
                        onNavigate={onNavigate}
                      />
                    ) : (
                      <ul className="mb-1 ml-7 mt-1 space-y-0.5 border-l border-sidebar-border pl-2">
                        {area.sections.map((sec) => (
                          <SectionLink
                            key={sec.to}
                            sec={sec}
                            on={section === sec.to}
                            onNavigate={onNavigate}
                          />
                        ))}
                      </ul>
                    )
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

/**
 * The sections of the current area as a bar on top of the page (mobile: the second tap; the
 * sidebar lists them on desktop). Absent for one-page areas and account pages.
 */
function AreaSections({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const area = areaOf(pathname);
  const section = activeSectionOf(pathname);
  const teamNav = useTeamNav(area?.id === "team");
  if (!area?.sections) return null;
  const sections = area.id === "team" ? teamNav.items : area.sections;
  return (
    <nav
      aria-label={fill(t("nav.areaSections"), { area: t(area.labelKey) })}
      className={cn(
        "-mx-3 mb-4 overflow-x-auto px-3 sm:-mx-6 sm:px-6",
        // Desktop shows the sections in the sidebar, unless the sidebar is compact.
        !compact && "lg:hidden",
      )}
      data-area-sections={area.id}
    >
      <ul className="flex min-w-max gap-1">
        {sections.map((sec) => {
          const on = section === sec.to;
          return (
            <li key={sec.to}>
              <Link
                to={sec.to}
                aria-current={on ? "page" : undefined}
                data-nav-section-active={on || undefined}
                data-tutorial-id={`area-section-${sec.to.slice(1)}`}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-medium text-muted-foreground",
                  on && "border-primary/50 bg-primary/10 font-semibold text-foreground",
                )}
              >
                {on ? (
                  <span aria-hidden className="size-1.5 rotate-45 rounded-[1px] bg-primary" />
                ) : null}
                {t(sec.labelKey)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** NAV 1.0 §4.3 — compact account: avatar, nickname, account id; options on demand. */
function AccountBlock({
  onNavigate,
  compact,
}: {
  onNavigate?: (() => void) | undefined;
  compact: boolean;
}) {
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: account } = useAccount();
  // PX 2.0: the footer shows the canonical player nick (same rule as the Dashboard greeting),
  // never the e-mail, the Steam 64-bit id or any internal identifier.
  const { data: player } = usePlayerProfile();
  const nick = canonicalNick(player, account);
  const onAccountPage = isOnPath(pathname, "/profile") || isOnPath(pathname, "/connected-accounts");
  const [open, setOpen] = useState(onAccountPage);
  const displayName = account?.display_name?.trim() || null;
  const name = nick ?? displayName ?? t("nav1.account.noNick");
  // The account's display name stays as a second line only when it adds information.
  const secondary = nick && displayName && displayName !== nick ? displayName : null;
  const avatar = (
    <UserAvatar
      source={account?.avatar_url ?? null}
      name={account?.display_name ?? account?.nickname ?? null}
      size={compact ? 32 : 36}
    />
  );
  if (compact)
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            to="/profile"
            aria-label={t("nav.openProfile")}
            aria-current={isOnPath(pathname, "/profile") ? "page" : undefined}
            className="flex justify-center rounded-md p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-nav-account="compact"
          >
            {avatar}
          </Link>
        </TooltipTrigger>
        <TooltipContent side="right">{name}</TooltipContent>
      </Tooltip>
    );
  return (
    <div
      className={cn(
        "rounded-md border border-sidebar-border bg-sidebar-accent/40 p-2",
        isOnPath(pathname, "/profile") &&
          "border-primary/40 shadow-[inset_3px_0_0_0_var(--primary)]",
      )}
      data-nav-profile-active={isOnPath(pathname, "/profile") || undefined}
      data-nav-account
    >
      <div className="flex items-center gap-2">
        <Link
          to="/profile"
          onClick={onNavigate}
          aria-current={isOnPath(pathname, "/profile") ? "page" : undefined}
          aria-label={t("nav.openProfile")}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-1 outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring"
        >
          {avatar}
          <div className="min-w-0">
            <p
              className="truncate text-sm font-medium text-foreground"
              title={name}
              data-nav-account-nick={nick ? "set" : "fallback"}
            >
              {name}
            </p>
            {secondary ? (
              <p className="truncate text-xs text-muted-foreground" title={secondary}>
                {secondary}
              </p>
            ) : null}
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="nav-account-options"
          aria-label={t("nav1.account.toggle")}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-nav-account-toggle
        >
          <ChevronDown
            className={cn("size-4 transition-transform", open && "rotate-180")}
            aria-hidden
          />
        </button>
      </div>
      {DEMO_DATA ? (
        <p className="mt-2 font-mono text-xs uppercase tracking-wider text-warning">
          {t("nav.demoSession")}
        </p>
      ) : null}
      {open ? (
        <div id="nav-account-options" className="mt-2">
          {/* VGL 5.2 (16): explicit entry to the profile, above "Sair". */}
          <Button
            asChild
            variant="outline"
            size="sm"
            className="w-full justify-start gap-2 px-2"
            data-nav-view-profile
          >
            <Link to="/profile" onClick={onNavigate}>
              <UserRound className="size-3.5" aria-hidden />
              {t("vgl52.nav.viewProfile")}
            </Link>
          </Button>
          {/* Contas Conectadas: integrations hub, between "Ver perfil" and "Sair". */}
          <ConnectedAccountsButton
            onNavigate={onNavigate}
            active={isOnPath(pathname, "/connected-accounts")}
          />
          <Button
            variant="ghost"
            size="sm"
            className="mt-1 w-full justify-start gap-2 px-2"
            onClick={async () => {
              onNavigate?.();
              await queryClient.cancelQueries();
              queryClient.clear();
              await signOutEverywhere();
              navigate({ to: "/login", replace: true });
            }}
          >
            <LogOut className="size-3.5" aria-hidden />
            {t("nav.logout")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function SidebarContent({
  onNavigate,
  compact = false,
  onToggleCompact,
}: {
  onNavigate?: (() => void) | undefined;
  /** Desktop only: icons + tooltips. The mobile drawer is always expanded. */
  compact?: boolean;
  onToggleCompact?: () => void;
}) {
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const { data: adminSession } = useAdminSession();
  const tip = (label: string, node: ReactNode) =>
    compact ? (
      <Tooltip>
        <TooltipTrigger asChild>{node}</TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    ) : (
      node
    );
  return (
    <div className={cn("flex h-full flex-col gap-5 p-4", compact && "items-stretch gap-4 px-2")}>
      <div className={cn("flex items-center gap-2", compact && "flex-col")}>
        <Brand
          className={cn("min-w-0 flex-1 px-1 py-2", compact && "flex-none px-0")}
          compact={compact}
          animated
        />
        {onToggleCompact ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleCompact}
            aria-label={compact ? t("nav1.sidebar.expand") : t("nav1.sidebar.collapse")}
            title={compact ? t("nav1.sidebar.expand") : t("nav1.sidebar.collapse")}
            className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
            data-nav-compact-toggle
          >
            {compact ? (
              <ChevronsRight className="size-4" aria-hidden />
            ) : (
              <ChevronsLeft className="size-4" aria-hidden />
            )}
          </Button>
        ) : null}
      </div>
      {tip(
        t(uploadNavItem.labelKey),
        <Button
          asChild
          variant="default"
          className={cn(
            "w-full justify-start gap-2",
            compact && "justify-center px-0",
            isOnPath(pathname, uploadNavItem.to) &&
              "ring-2 ring-primary/60 ring-offset-2 ring-offset-sidebar",
          )}
        >
          <Link
            to={uploadNavItem.to}
            onClick={onNavigate}
            data-tutorial-id="nav-upload"
            aria-label={compact ? t(uploadNavItem.labelKey) : undefined}
            aria-current={isOnPath(pathname, uploadNavItem.to) ? "page" : undefined}
          >
            <Upload className="size-4" aria-hidden />
            {compact ? null : t(uploadNavItem.labelKey)}
            <PendingActionsBadge className={compact ? "absolute -right-1 -top-1" : "ml-auto"} />
          </Link>
        </Button>,
      )}
      <div className="-mx-1 flex-1 overflow-y-auto px-1">
        <NavLinks onNavigate={onNavigate} compact={compact} />
      </div>
      {/* NAV 1.0 — GLOBAL SUPPORT: Tutorial e Suporte, then the install entry. */}
      <div className="space-y-1" data-nav-category="support">
        {/* ONBOARDING 1.0: the Guided Academy is always one tap away. */}
        {tip(
          t("acad.nav"),
          <Button
            asChild
            variant="ghost"
            className={cn(
              "w-full justify-start gap-2",
              compact && "justify-center px-0",
              isOnPath(pathname, "/support") && ACTIVE_ITEM,
            )}
          >
            <Link
              to="/support"
              onClick={onNavigate}
              aria-current={isOnPath(pathname, "/support") ? "page" : undefined}
              aria-label={compact ? t("acad.nav") : undefined}
              data-tutorial-id="nav-support"
              data-nav-academy
            >
              <LifeBuoy className="size-4" aria-hidden />
              {compact ? null : t("acad.nav")}
            </Link>
          </Button>,
        )}
        {/* PWA Install 2.0: below Tutorial e Suporte, above the account; only while not installed. */}
        <InstallAppButton compact={compact} />
        {adminSession
          ? tip(
              t("admin.area"),
              <Button
                asChild
                variant="outline"
                className={cn(
                  "w-full justify-start gap-2",
                  compact && "justify-center px-0",
                  isOnPath(pathname, "/admin") && ACTIVE_ITEM,
                )}
              >
                <Link
                  to="/admin"
                  onClick={onNavigate}
                  aria-current={isOnPath(pathname, "/admin") ? "page" : undefined}
                  aria-label={compact ? t("admin.area") : undefined}
                >
                  <Shield className="size-4" aria-hidden />
                  {compact ? null : t("admin.area")}
                </Link>
              </Button>,
            )
          : null}
      </div>
      {/* NAV 1.0 — PERSONAL SPACE */}
      <div data-nav-category="personal">
        {compact ? null : (
          <p className="mb-1.5 px-1 font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground/70">
            {t("nav1.account.label")}
          </p>
        )}
        <AccountBlock onNavigate={onNavigate} compact={compact} />
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const t = useT();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [compact, setCompact] = useCompactSidebar();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigating = useRouterState({ select: (s) => s.status === "pending" });
  // PX 2.0 "Painel inicial": the first authenticated page after a sign-in consumes the marker.
  useStartPanelRedirect(pathname);
  // Same cached query as the activation gate (no extra request once it has loaded).
  const activation = useQuery({
    queryKey: ACTIVATION_QUERY_KEY,
    queryFn: () => getActivationState(),
    enabled: !DEMO_DATA,
    staleTime: 60_000,
  });
  const activated = DEMO_DATA || activation.data?.activated === true;
  const currentItem = [...navItems, uploadNavItem].find((i) => i.to === pathname);
  const currentArea = areaOf(pathname);
  const current = currentItem
    ? t(currentItem.labelKey)
    : currentArea
      ? t(currentArea.labelKey)
      : "CS2 PRO";

  return (
    <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
      <TooltipProvider delayDuration={150}>
        <div className="min-h-screen min-w-0 overflow-x-clip bg-background bg-[radial-gradient(1200px_600px_at_80%_-10%,color-mix(in_oklch,var(--primary)_6%,transparent),transparent)]">
          {/* PWA banner waits until setup is done (setup owns the bottom of the screen) and never covers a
              message composer (Coach pages). */}
          <InstallInvite
            suppressed={!activated || COMPOSER_PAGES.some((p) => isOnPath(pathname, p))}
          />
          {/* Desktop sidebar: expanded or compact (NAV 1.0 §4.6) */}
          <aside
            className={cn(
              "fixed inset-y-0 left-0 z-30 hidden border-r border-sidebar-border bg-sidebar lg:block",
              compact ? "w-16" : "w-64",
            )}
            data-nav-sidebar={compact ? "compact" : "expanded"}
          >
            <SidebarContent compact={compact} onToggleCompact={() => setCompact(!compact)} />
          </aside>

          {/* Mobile drawer — Radix Dialog: Esc closes, focus is trapped while open and returns to
            the menu button on close (UX-1 M-4 / R-20). */}
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm lg:hidden" />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              data-mobile-menu
              className="fixed inset-y-0 left-0 z-50 w-[min(18rem,calc(100vw-2rem))] border-r border-sidebar-border bg-sidebar focus:outline-none lg:hidden"
            >
              <DialogPrimitive.Title className="sr-only">
                {t("nav.mainLabel")}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("nav.closeMenu")}
                  className="absolute right-2 top-2.5 z-10 size-11 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </Button>
              </DialogPrimitive.Close>
              <SidebarContent onNavigate={() => setMobileOpen(false)} />
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>

          <div className={compact ? "lg:pl-16" : "lg:pl-64"}>
            {/* Header. Mobile: [menu] [logo] [search] [notifications] [language] (upload: menu,
                Dashboard and pending-action banner — Advanced Defense UX §1.3).
                Desktop: [page title] [search, always open] [notifications] [language]. */}
            <header className="sticky top-0 z-20 flex h-16 items-center gap-1.5 border-b border-border bg-background/85 px-3 backdrop-blur-md sm:gap-3 sm:px-6">
              <RouteTransitionBar active={navigating} />
              <DialogPrimitive.Trigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 shrink-0 text-muted-foreground hover:text-foreground lg:hidden"
                  aria-label={t("nav.openMenu")}
                  aria-expanded={mobileOpen}
                  data-tutorial-id="header-menu"
                >
                  <Menu className="size-5" aria-hidden />
                </Button>
              </DialogPrimitive.Trigger>
              <MobileBrandLogo />
              <div className="hidden min-w-0 flex-1 lg:block">
                <p
                  className="truncate font-display text-sm font-semibold uppercase tracking-[0.16em] text-foreground"
                  data-header-title
                >
                  {current}
                </p>
              </div>
              <div className="flex-1 lg:hidden" aria-hidden />
              <DesktopNavSearch />
              <MobileNavSearch />
              {DEMO_DATA ? (
                <span className="hidden rounded-sm border border-warning/40 bg-warning/10 px-2 py-1 font-mono text-xs uppercase tracking-wider text-warning sm:inline">
                  {t("nav.demoMode")}
                </span>
              ) : null}
              {DEMO_DATA ? null : <NotificationBell />}
              <LanguageSelector compact />
            </header>

            <main className="vglx-page mx-auto w-full min-w-0 max-w-[1400px] px-3 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 sm:pt-6 lg:pb-12">
              {/* Compact desktop sidebar: the area's sections move to a bar above the page. */}
              {compact ? (
                <div className="hidden lg:block">
                  <AreaSections compact />
                </div>
              ) : null}
              {children}
            </main>
          </div>

          {/* Mobile bottom navigation — five primary destinations (Times is the G5 icon); Coach remains available via CoachFab. */}
          <nav
            aria-label={t("nav.quickLabel")}
            className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
            data-mobile-bottom-nav
          >
            {navAreas
              .filter((area) => area.id !== "coach")
              .map((area) => {
                const isActive = areaOf(pathname)?.id === area.id;
                return (
                  <Link
                    key={area.id}
                    to={area.to}
                    aria-current={isActive ? "page" : undefined}
                    data-bottom-area={area.id}
                    data-tutorial-id={`bottom-${area.id}`}
                    className={cn(
                      "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 px-0.5 py-2 text-center text-xs font-medium leading-tight text-muted-foreground transition-colors",
                      isActive &&
                        "relative font-semibold text-primary before:absolute before:inset-x-4 before:top-0 before:h-0.5 before:rounded-full before:bg-primary",
                    )}
                  >
                    <area.icon className="size-5" aria-hidden />
                    <span className="break-words">{t(area.labelKey)}</span>
                  </Link>
                );
              })}
          </nav>

          {/* Match Importer 1.3.0: direct imports started from the extension popup. */}
          <DirectImportBridge />

          {/* Floating Coach access at every width (UX-1 R-12 / M-10) — only once the account is
              activated (ONBOARDING 1.0: the Coach needs the player's matches). */}
          {activated ? <CoachFab /> : null}
        </div>
      </TooltipProvider>
    </DialogPrimitive.Root>
  );
}
