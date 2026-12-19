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
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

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
import { MY_TEAM_STATE_KEY, toNavInput, useTeamNav } from "@/components/team/useTeamNav";
import {
  T as FX,
  arriveInSequence,
  clearDrawerTarget,
  drawerOpenOnMount,
  glideFrom,
  leaveInSequence,
  rectOf,
  reducedMotion,
  setHandOver,
  takeHandOver,
} from "@/components/layout/teamWorkspaceTransition";
import { getMyTeamState, type MyTeamState } from "@/lib/team/teamCore.functions";
import { teamNavMode } from "@/lib/team/teamNav";
import {
  NAV_CATEGORIES,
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

/**
 * PX 2.0 fechamento — Times groups behave as an accordion: only the group of the current page is
 * open; the user may open another one by hand (which closes the rest). Every page remounts the
 * sidebar, so the group open on the previous page is remembered here for one hop: the new page
 * starts with it open and then animates to its own group (close + open, ~300 ms).
 */
let lastOpenTeamGroup: TeamGroupId | null = null;

/** UX mobile 1.0: the desktop sidebar plays the main-menu entrance once per page load. */
let mainIntroPlayed = false;
/** The drawer slides in first (~280 ms); its items start arriving while it settles. */
const MAIN_INTRO_DELAY_DRAWER = 140;
const MAIN_INTRO_DELAY = 60;

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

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
        {/* UX mobile 1.0: the vertical lime line alone marks the selected sub-item (no diamond);
            the spacer keeps every label at the same position. */}
        <span aria-hidden className="size-1.5 shrink-0" data-nav-section-spacer />
        {t(sec.labelKey)}
      </Link>
    </li>
  );
}

/**
 * UX 1.1: the sub-items of the Times workspace use the main menu's sub-list design — a thin
 * vertical rule on the left, and the selected item marked by the lime segment on that rule.
 */
const WORKSPACE_SUBLIST = "mb-1 ml-4 mt-0.5 border-l border-sidebar-border pl-2";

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
  /** PX 2.0: inside the team workspace the groups are listed without the indent. */
  workspace?: boolean;
}) {
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const activeGroup = teamGroupOf(pathname);
  const [openGroup, setOpenGroup] = useState<TeamGroupId | null>(() =>
    lastOpenTeamGroup && lastOpenTeamGroup !== activeGroup ? lastOpenTeamGroup : activeGroup,
  );
  // The page's own group opens and the previous one closes, animated (next frame).
  useEffect(() => {
    const id = requestAnimationFrame(() => setOpenGroup(activeGroup));
    return () => cancelAnimationFrame(id);
  }, [activeGroup]);
  useEffect(() => {
    lastOpenTeamGroup = openGroup;
  }, [openGroup]);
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
        <ul className={cn("space-y-0.5", workspace && WORKSPACE_SUBLIST)} data-px2-fx="group">
          {loose.map((sec) => (
            <SectionLink key={sec.to} sec={sec} on={section === sec.to} onNavigate={onNavigate} />
          ))}
        </ul>
      ) : null}
      {groups.map((g) => {
        const open = openGroup === g.id;
        const listId = `team-group-${g.id}`;
        return (
          <div
            key={g.id}
            data-team-group={g.id}
            data-team-group-open={open || undefined}
            data-px2-fx="group"
          >
            <button
              type="button"
              aria-expanded={open}
              aria-controls={listId}
              aria-label={fill(t("nav1.team.toggle"), { group: t(g.labelKey) })}
              onClick={() => setOpenGroup(open ? null : g.id)}
              className="flex min-h-8 w-full items-center gap-2 rounded px-2 text-left font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground/80 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="text-primary/80">{g.index}</span>
              <span className="min-w-0 flex-1 truncate">{t(g.labelKey)}</span>
              <ChevronDown
                className={cn(
                  "size-3.5 shrink-0 transition-transform duration-300",
                  open && "rotate-180",
                )}
                aria-hidden
              />
            </button>
            {/* Smooth open/close: grid rows 0fr ↔ 1fr; closed items are inert (no tab stop). */}
            <div
              id={listId}
              inert={!open}
              className={cn(
                "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
                open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
              )}
            >
              {/* The clipping box (needed by the 0fr ↔ 1fr animation) wraps the list, so the lime
                  marker drawn on the list's left rule is never cut off. */}
              <div className="min-h-0 overflow-hidden">
                <ul
                  className={cn("space-y-0.5", workspace && WORKSPACE_SUBLIST)}
                  data-team-sublist={g.id}
                >
                  {g.items.map((sec) => (
                    <SectionLink
                      key={sec.to}
                      sec={sec}
                      on={section === sec.to}
                      onNavigate={onNavigate}
                    />
                  ))}
                </ul>
              </div>
            </div>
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
  onActivate,
}: {
  area: NavArea;
  compact: boolean;
  onNavigate?: (() => void) | undefined;
  /** PX 2.0 fechamento: "Times" runs the animated hand-over instead of a plain navigation. */
  onActivate?: ((e: ReactMouseEvent<HTMLAnchorElement>) => void) | undefined;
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
      onClick={onActivate ?? onNavigate}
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
 * client flag or preference), the team menu replaces the player menu while a Times page is open:
 * "Voltar", the team mini-card (opens /team), the TIMES title (same icon as the main menu) and
 * groups 01–05 listing exactly the server-authorized destinations. Same width, no layout shift.
 * Entering from the main menu and leaving with "Voltar" are animated hand-overs
 * (teamWorkspaceTransition.ts); refreshes, direct URLs and moves inside the workspace are not.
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
  const navigate = useNavigate();
  const drawer = onNavigate !== undefined;
  const root = useRef<HTMLElement>(null);
  const leaving = useRef(false);
  const timesArea = areaOf("/team");
  const active = team.status === "active";
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const onDashboard = pathname === "/team";
  const initials =
    (team.tag || team.name)
      .replace(/[^\p{L}\p{N}]/gu, "")
      .slice(0, 3)
      .toUpperCase() || "?";

  // Second half of "enter": the title arrives from where the main-menu "Times" link was.
  useIsoLayoutEffect(() => {
    const h = takeHandOver("enter", drawer);
    const el = root.current;
    if (!h || !el) return;
    const title = el.querySelector<HTMLElement>('[data-px2-fx="title"]');
    glideFrom(title, h.from, h.elapsed);
    arriveInSequence(
      [...el.querySelectorAll('[data-px2-fx="back"], [data-px2-fx="card"]')],
      { y: -6 },
      FX.arriveDelay,
      h.elapsed,
    );
    arriveInSequence(
      [...el.querySelectorAll('[data-px2-fx="group"]')],
      { y: 8 },
      FX.arriveDelay + 2 * FX.arriveStep,
      h.elapsed,
    );
    // Keyboard users keep their place; a mouse/touch click must not leave a focus ring behind.
    if (h.keyboard && document.activeElement === document.body)
      title?.focus({ preventScroll: true });
  }, []);

  // First half of "exit": groups fold up toward the title, then the card and "Voltar".
  function back(e: ReactMouseEvent<HTMLAnchorElement>) {
    const el = root.current;
    if (!el || reducedMotion() || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) {
      onNavigate?.();
      return;
    }
    e.preventDefault();
    if (leaving.current) return;
    leaving.current = true;
    // detail 0: activated with Enter/Space, not a pointer click.
    const keyboard = e.detail === 0;
    const startPath = window.location.pathname;
    const out = [
      ...[...el.querySelectorAll('[data-px2-fx="group"]')].reverse(),
      el.querySelector('[data-px2-fx="card"]'),
      el.querySelector('[data-px2-fx="back"]'),
    ].filter((x): x is Element => !!x);
    void leaveInSequence(out, { y: -8 }).then(() => {
      // The user went somewhere else meanwhile: that navigation wins.
      if (window.location.pathname !== startPath) return;
      const from = rectOf(el.querySelector('[data-px2-fx="title"]'));
      if (from) setHandOver({ kind: "exit", from, drawer, keyboard }, "/dashboard");
      void navigate({ to: "/dashboard" });
    });
  }

  return (
    <nav ref={root} className="space-y-3" aria-label={t("px2.team.workspace")} data-team-workspace>
      <Link
        to="/dashboard"
        onClick={back}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        data-team-workspace-back
        data-px2-fx="back"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("px2.team.back")}
      </Link>
      {/* PX 2.0 fechamento: no permanent "selected" outline — hover and keyboard focus only. */}
      <Link
        to="/team"
        onClick={onNavigate}
        aria-current={onDashboard ? "page" : undefined}
        aria-label={`${t("px2.team.openDashboard")}: ${team.name}`}
        title={team.name}
        className="flex items-center gap-3 rounded-md border border-sidebar-border bg-sidebar-accent/40 p-2 transition-colors hover:border-primary/40 hover:bg-sidebar-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        data-team-workspace-card
        data-px2-fx="card"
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
      {/* PX 2.0 fechamento: the workspace title — same icon and box as the main-menu "Times" row,
          so the hand-over animation moves one continuous element. */}
      <div
        role="heading"
        aria-level={2}
        tabIndex={-1}
        className="flex min-h-11 items-center gap-3 rounded-md border border-transparent px-3 py-2.5 text-sm font-semibold uppercase tracking-[0.12em] text-foreground focus:outline-none"
        data-px2-fx="title"
        data-team-workspace-title
      >
        {timesArea ? <timesArea.icon className="size-4 shrink-0 text-primary" aria-hidden /> : null}
        <span className="truncate">{timesArea ? t(timesArea.labelKey) : "Times"}</span>
      </div>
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
    <MainNav
      onNavigate={onNavigate}
      compact={compact}
      active={active}
      section={section}
      teamItems={teamNav.items}
    />
  );
}

function MainNav({
  onNavigate,
  compact,
  active,
  section,
  teamItems,
}: {
  onNavigate?: (() => void) | undefined;
  compact: boolean;
  active: NavArea | null | undefined;
  section: string | null;
  teamItems: NavItem[];
}) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const drawer = onNavigate !== undefined;
  const root = useRef<HTMLElement>(null);
  const leaving = useRef(false);

  // Second half of "exit": the "Times" link descends from where the workspace title was, then
  // the other items come back one by one.
  useIsoLayoutEffect(() => {
    const h = takeHandOver("exit", drawer);
    const el = root.current;
    if (!el) return;
    if (!h) {
      // UX mobile 1.0 — opening: the main items arrive one by one, top to bottom. Every time the
      // drawer opens (its content mounts on open); on the desktop sidebar once per page load —
      // never again on a page change (each page remounts the sidebar). Not with reduced motion.
      const play = drawer || !mainIntroPlayed;
      mainIntroPlayed = true;
      if (play && !reducedMotion())
        arriveInSequence(
          [...el.querySelectorAll("[data-nav-area]")],
          { y: -6 },
          drawer ? MAIN_INTRO_DELAY_DRAWER : MAIN_INTRO_DELAY,
        );
      return;
    }
    mainIntroPlayed = true;
    const link = el.querySelector<HTMLElement>('[data-nav-area="team"] a');
    glideFrom(link, h.from, h.elapsed);
    arriveInSequence(
      [...el.querySelectorAll('[data-px2-fx="main"]')],
      { x: -10 },
      FX.arriveDelay,
      h.elapsed,
    );
    if (h.keyboard && document.activeElement === document.body)
      link?.focus({ preventScroll: true });
  }, []);

  // Membership is read (and cached) before the click whenever possible; it only decides whether
  // to animate — the workspace itself still renders from the server state on /team.
  const prefetchTeam = () =>
    void queryClient.prefetchQuery({
      queryKey: MY_TEAM_STATE_KEY,
      queryFn: () => getMyTeamState(),
      staleTime: 30_000,
    });

  // First half of "enter": the other items leave one by one; then the route changes.
  async function enterTimes(e: ReactMouseEvent<HTMLAnchorElement>) {
    const el = root.current;
    if (
      !el ||
      compact ||
      reducedMotion() ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey
    ) {
      onNavigate?.();
      return;
    }
    e.preventDefault();
    if (leaving.current) return;
    leaving.current = true;
    // detail 0: activated with Enter/Space, not a pointer click.
    const keyboard = e.detail === 0;
    const startPath = window.location.pathname;
    const items = [...el.querySelectorAll('[data-px2-fx="main"]')];
    const cached = queryClient.getQueryData<MyTeamState>(MY_TEAM_STATE_KEY) ?? null;
    if (cached && teamNavMode(toNavInput(cached)) !== "member") {
      leaving.current = false;
      onNavigate?.();
      void navigate({ to: "/team" });
      return;
    }
    // Feedback starts at once; membership (if not cached yet) is read while the items leave.
    const leave = leaveInSequence(items, { x: -10 });
    const state =
      cached ??
      (await Promise.race([
        queryClient
          .fetchQuery({ queryKey: MY_TEAM_STATE_KEY, queryFn: () => getMyTeamState() })
          .catch(() => null),
        new Promise<null>((r) => setTimeout(() => r(null), 1500)),
      ]));
    const member = !!state && teamNavMode(toNavInput(state)) === "member";
    if (!member) {
      // No workspace to hand over to: restore the menu and navigate plainly.
      for (const item of items) for (const a of item.getAnimations()) a.cancel();
      leaving.current = false;
      onNavigate?.();
      void navigate({ to: "/team" });
      return;
    }
    await leave;
    if (window.location.pathname !== startPath) return;
    const from = rectOf(el.querySelector('[data-nav-area="team"] a'));
    if (from) setHandOver({ kind: "enter", from, drawer, keyboard }, "/team");
    void navigate({ to: "/team" });
  }

  return (
    <nav ref={root} className="space-y-4" aria-label={t("nav.mainLabel")}>
      {NAV_CATEGORIES.filter((c) => c.areas.length > 0).map((category) => (
        <div key={category.id} data-nav-category={category.id}>
          {compact ? null : (
            <p
              className="mb-1.5 px-3 font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground/70"
              data-px2-fx="main"
            >
              {t(category.labelKey)}
            </p>
          )}
          <div className="space-y-1">
            {categoryAreas(category).map((area) => {
              const isActive = active?.id === area.id;
              const times = area.id === "team";
              return (
                <div
                  key={area.id}
                  data-nav-area={area.id}
                  data-nav-active={isActive || undefined}
                  data-px2-fx={times ? "times" : "main"}
                  onPointerEnter={times ? prefetchTeam : undefined}
                  onFocusCapture={times ? prefetchTeam : undefined}
                  onTouchStart={times ? prefetchTeam : undefined}
                >
                  <AreaLink
                    area={area}
                    compact={compact}
                    onNavigate={onNavigate}
                    onActivate={times && !isActive ? enterTimes : undefined}
                  />
                  {isActive && area.sections && !compact ? (
                    times ? (
                      <TeamSections items={teamItems} section={section} onNavigate={onNavigate} />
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
              // UX mobile 1.0: inactive = the same grey as every other inactive menu item.
              isOnPath(pathname, "/support")
                ? ACTIVE_ITEM
                : "font-medium text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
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
  // PX 2.0 fechamento: a Times hand-over started in the drawer finishes in the drawer — also
  // when the router swaps this page's own <AppShell> in after the route code has loaded.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mobileOpen, setMobileOpenState] = useState(() => drawerOpenOnMount(pathname));
  // Opened by a hand-over on mount: already on screen, so it must not slide in again.
  const [drawerFromHandOver, setDrawerFromHandOver] = useState(mobileOpen);
  const setMobileOpen = (open: boolean) => {
    if (!open) clearDrawerTarget();
    setDrawerFromHandOver(false);
    setMobileOpenState(open);
  };
  const [compact, setCompact] = useCompactSidebar();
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
      : "CS2 INSIGHTS";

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
            {/* UX mobile 1.0: slide + fade in from the left, the reverse on close. Radix keeps the
                drawer mounted until the exit animation ends (no early unmount, no stuck overlay).
                A drawer reopened by a Times hand-over appears without sliding in again. */}
            <DialogPrimitive.Overlay
              className={cn(
                "fixed inset-0 z-50 bg-background/80 backdrop-blur-sm lg:hidden",
                "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-200",
                !drawerFromHandOver &&
                  "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-300",
              )}
              data-mobile-menu-overlay
            />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              data-mobile-menu
              className={cn(
                "fixed inset-y-0 left-0 z-50 w-[min(18rem,calc(100vw-2rem))] border-r border-sidebar-border bg-sidebar focus:outline-none lg:hidden",
                "data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=closed]:fade-out-0 data-[state=closed]:duration-200 data-[state=closed]:ease-in",
                !drawerFromHandOver &&
                  "data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=open]:fade-in-0 data-[state=open]:duration-300 data-[state=open]:ease-out",
              )}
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
