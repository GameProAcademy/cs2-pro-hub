/**
 * VGL Admin 1.0 — CS2 PRO Command Center shell.
 *
 * Replaces the horizontal, side-scrolling tab bar with a grouped sidebar (collapsible on
 * desktop, a focus-trapped drawer on mobile), breadcrumbs, an environment badge and a command
 * palette (Ctrl/⌘ + K). Presentation only: authorisation stays in the `/admin` route gate and
 * in every server function (`resolveAdmin` / `requireMaster`); nothing here grants access.
 *
 * The brand keeps its official symbol and words on one line; the administrative role is a
 * separate chip, so "ADMINISTRAÇÃO / MASTER ADMIN" never competes with "CS2 PRO / AI COACH".
 */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Command as CommandIcon,
  Menu,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import gameproSymbol from "@/assets/gamepro-symbol.png";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useT } from "@/i18n";
import type { AdminSession } from "@/lib/admin.functions";
import { getAdminPipelineOverview } from "@/lib/pipeline-admin.functions";
import { cn } from "@/lib/utils";

import { AdminCommandPalette, useCommandPaletteHotkey } from "./AdminCommandPalette";
import { EnvBadge } from "./AdminKit";
import {
  ADMIN_NAV,
  adminEnvironment,
  adminLocation,
  isShortcutActive,
  type AdminNavItem,
} from "./adminNav";

const COLLAPSE_KEY = "cs2pro.admin.sidebar.collapsed";

/** Non-production tools carry their kind under the label (the badge would truncate it). */
const ENV_INK = {
  prod: "text-primary",
  diagnostic: "text-context",
  staging: "text-warning",
  lab: "text-muted-foreground",
} as const;

/** Brand lockup: official symbol, "CS2 PRO" + "AI COACH" on fixed lines, never wrapped. */
function AdminBrand({ collapsed }: { collapsed: boolean }) {
  const t = useT();
  return (
    <Link
      to="/admin"
      aria-label={t("brand.ariaLabel")}
      className="group flex min-w-0 items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-admin-brand
    >
      <span className="relative flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-elevated shadow-[var(--shadow-card)] transition-colors group-hover:border-primary/50">
        <img
          src={gameproSymbol}
          alt="GamePro"
          width={28}
          height={28}
          className="size-7 object-contain"
        />
      </span>
      {collapsed ? null : (
        <span className="min-w-0 whitespace-nowrap leading-none">
          <span className="block font-display text-base font-bold uppercase tracking-[0.14em] text-foreground">
            CS2 PRO
          </span>
          <span className="mt-1 block font-mono text-xs uppercase tracking-[0.24em] text-primary">
            AI COACH
          </span>
        </span>
      )}
    </Link>
  );
}

/** Role chip, apart from the brand: the console and who operates it. */
function RoleChip({ session, collapsed }: { session: AdminSession; collapsed: boolean }) {
  const t = useT();
  if (collapsed)
    return (
      <span
        className="mx-auto flex size-8 items-center justify-center rounded-md border border-primary/35 bg-primary/10 text-primary"
        title={`${t("adminx.console")} · ${t(session.isMaster ? "admin.role.admin_master" : "admin.role.admin")}`}
      >
        <ShieldCheck className="size-4" aria-hidden />
      </span>
    );
  return (
    <div
      className="flex items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/[0.06] px-3 py-2"
      data-admin-role
    >
      <span className="min-w-0">
        <span className="block font-mono text-xs uppercase tracking-[0.2em] text-primary">
          {t("adminx.console")}
        </span>
        <span className="mt-0.5 block truncate font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
          {t(session.isMaster ? "admin.role.admin_master" : "admin.role.admin")}
        </span>
      </span>
      <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden />
    </div>
  );
}

function useSidebarCollapsed() {
  // Starts expanded on both server and client (no hydration mismatch); the stored choice is
  // applied after mount. Storage can be unavailable (private mode): the default stays.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {
      /* default stays */
    }
  }, []);
  const toggle = useCallback(() => {
    setCollapsed((c) => {
      try {
        window.localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        /* not persisted */
      }
      return !c;
    });
  }, []);
  return [collapsed, toggle] as const;
}

/** Live pipeline activity for the sidebar badge (shared query with the pipeline page). */
function usePipelineActivity() {
  return useQuery({
    queryKey: ["admin", "pipeline"],
    queryFn: () => getAdminPipelineOverview(),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
}

function NavItemLink({
  item,
  collapsed,
  active,
  badge,
  onNavigate,
}: {
  item: AdminNavItem;
  collapsed: boolean;
  active: boolean;
  badge?: number | undefined;
  onNavigate?: (() => void) | undefined;
}) {
  const t = useT();
  const label = t(item.labelKey);
  const className = cn(
    "group relative flex min-h-10 items-center gap-3 rounded-md px-3 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
    active
      ? "bg-secondary text-foreground shadow-[inset_3px_0_0_0_var(--primary)]"
      : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
    collapsed && "justify-center px-0",
  );
  const inner = (
    <>
      <item.icon
        className={cn(
          "size-4 shrink-0 transition-colors",
          active ? "text-primary" : "group-hover:text-foreground",
        )}
        aria-hidden
      />
      {collapsed ? null : (
        <span className="min-w-0 flex-1 py-1.5 leading-tight">
          <span className="block">{label}</span>
          {item.env !== "prod" ? (
            <span
              className={cn(
                "mt-0.5 block font-mono text-xs uppercase tracking-wider",
                ENV_INK[item.env],
              )}
              data-admin-env={item.env}
            >
              {t(`adminx.env.${item.env}`)}
            </span>
          ) : null}
        </span>
      )}
      {badge ? (
        <span
          className={cn(
            "inline-flex min-w-5 items-center justify-center rounded-full bg-context px-1.5 font-mono text-xs font-semibold text-context-foreground",
            collapsed && "absolute right-1 top-1 min-w-4 px-1 text-[0.75rem]",
          )}
          aria-label={t("adminx.nav.processingBadge").replace("{n}", String(badge))}
        >
          {badge}
        </span>
      ) : null}
    </>
  );
  const link =
    item.to === "/admin/users" ? (
      <Link
        to="/admin/users"
        search={item.search ?? {}}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={className}
        data-admin-nav={item.id}
      >
        {inner}
      </Link>
    ) : (
      <Link
        to={item.to}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={className}
        data-admin-nav={item.id}
      >
        {inner}
      </Link>
    );
  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

function SidebarNav({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: (() => void) | undefined;
}) {
  const t = useT();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({
    select: (s) => s.location.search as { status?: string; role?: string },
  });
  const here = adminLocation(pathname);
  const pipeline = usePipelineActivity();
  const processing = pipeline.data
    ? pipeline.data.counts.processing + pipeline.data.counts.pending
    : 0;
  const onUsersList = pathname.replace(/\/+$/, "") === "/admin/users";
  const shortcutActive = ADMIN_NAV.some((g) =>
    g.items.some((i) => onUsersList && isShortcutActive(i, search)),
  );

  return (
    <nav aria-label={t("adminx.nav.label")} className="space-y-5">
      {ADMIN_NAV.map((group) => (
        <div key={group.id} data-admin-group={group.id}>
          {collapsed ? (
            <span aria-hidden className="mx-auto mb-2 block h-px w-6 bg-border" />
          ) : (
            <p className="mb-1.5 px-3 font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground/80">
              {t(group.labelKey)}
            </p>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = item.search
                ? onUsersList && isShortcutActive(item, search)
                : here?.item.id === item.id &&
                  !(item.id === "users-all" && onUsersList && shortcutActive);
              return (
                <li key={item.id}>
                  <NavItemLink
                    item={item}
                    collapsed={collapsed}
                    active={active}
                    badge={item.id === "pipeline" && processing > 0 ? processing : undefined}
                    onNavigate={onNavigate}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SidebarBody({
  session,
  collapsed,
  onToggle,
  onNavigate,
}: {
  session: AdminSession;
  collapsed: boolean;
  onToggle?: (() => void) | undefined;
  onNavigate?: (() => void) | undefined;
}) {
  const t = useT();
  return (
    <div className={cn("flex h-full flex-col gap-4 p-3", !collapsed && "p-4")}>
      <div className={cn("px-1 py-1", collapsed && "flex justify-center px-0")}>
        <AdminBrand collapsed={collapsed} />
      </div>
      <RoleChip session={session} collapsed={collapsed} />
      <div className="-mx-1 flex-1 overflow-y-auto px-1">
        <SidebarNav collapsed={collapsed} onNavigate={onNavigate} />
      </div>
      <div className="space-y-2 border-t border-sidebar-border pt-3">
        <Button
          asChild
          variant="outline"
          size="sm"
          className={cn("w-full gap-2", collapsed ? "justify-center px-0" : "justify-start")}
        >
          <Link to="/dashboard" onClick={onNavigate} aria-label={t("admin.nav.backToApp")}>
            <ArrowLeft className="size-3.5" aria-hidden />
            {collapsed ? null : t("admin.nav.backToApp")}
          </Link>
        </Button>
        {onToggle ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onToggle}
            className={cn(
              "w-full gap-2 text-muted-foreground",
              collapsed ? "justify-center px-0" : "justify-start",
            )}
            aria-label={t(collapsed ? "adminx.nav.expand" : "adminx.nav.collapse")}
            aria-expanded={!collapsed}
            data-admin-collapse
          >
            {collapsed ? (
              <ChevronsRight className="size-4" aria-hidden />
            ) : (
              <>
                <ChevronsLeft className="size-4" aria-hidden />
                {t("adminx.nav.collapse")}
              </>
            )}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Breadcrumbs({ trail }: { trail?: ReactNode }) {
  const t = useT();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const here = adminLocation(pathname);
  return (
    <nav aria-label={t("adminx.breadcrumb")} className="min-w-0" data-admin-breadcrumb>
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        <li className="hidden shrink-0 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground sm:block">
          {here ? t(here.group.labelKey) : t("adminx.console")}
        </li>
        {here ? (
          <>
            <ChevronRight
              className="hidden size-3.5 shrink-0 text-muted-foreground/60 sm:block"
              aria-hidden
            />
            <li className="min-w-0 truncate">
              {here.detail || trail ? (
                here.item.to === "/admin/users" ? (
                  <Link
                    to="/admin/users"
                    search={{}}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    {t(here.item.labelKey)}
                  </Link>
                ) : (
                  <Link to={here.item.to} className="text-muted-foreground hover:text-foreground">
                    {t(here.item.labelKey)}
                  </Link>
                )
              ) : (
                <span aria-current="page" className="font-semibold text-foreground">
                  {t(here.item.labelKey)}
                </span>
              )}
            </li>
            {here.item.env !== "prod" ? (
              <li className="hidden shrink-0 sm:block">
                <EnvBadge env={here.item.env} />
              </li>
            ) : null}
          </>
        ) : null}
        {trail ? (
          <>
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden />
            <li aria-current="page" className="min-w-0 truncate font-semibold text-foreground">
              {trail}
            </li>
          </>
        ) : null}
      </ol>
    </nav>
  );
}

function EnvironmentBadge() {
  const t = useT();
  const [env, setEnv] = useState<"production" | "preview" | "local">("production");
  useEffect(() => setEnv(adminEnvironment(window.location.hostname)), []);
  return (
    <span
      className={cn(
        "hidden items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-xs uppercase tracking-wider md:inline-flex",
        env === "production"
          ? "border-primary/35 text-primary"
          : "border-warning/45 bg-warning/10 text-warning",
      )}
      data-admin-environment={env}
    >
      <span
        aria-hidden
        className={cn("size-1.5 rounded-full", env === "production" ? "bg-primary" : "bg-warning")}
      />
      {t(`adminx.environment.${env}`)}
    </span>
  );
}

export function AdminShell({
  session,
  children,
  trail,
}: {
  session: AdminSession;
  children: ReactNode;
  /** Extra breadcrumb after the page (e.g. the user being viewed). */
  trail?: ReactNode;
}) {
  const t = useT();
  const [collapsed, toggleCollapsed] = useSidebarCollapsed();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  useCommandPaletteHotkey(setPaletteOpen);
  const [isMac, setIsMac] = useState(false);
  useEffect(() => setIsMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);

  return (
    <TooltipProvider delayDuration={150}>
      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <div
          className="min-h-screen min-w-0 overflow-x-clip bg-background bg-[radial-gradient(1100px_520px_at_85%_-10%,color-mix(in_oklch,var(--primary)_5%,transparent),transparent),radial-gradient(900px_480px_at_0%_110%,color-mix(in_oklch,var(--context)_4%,transparent),transparent)]"
          data-admin-shell
          data-admin-collapsed={collapsed ? "true" : "false"}
        >
          {/* Desktop sidebar */}
          <aside
            className={cn(
              "fixed inset-y-0 left-0 z-30 hidden border-r border-sidebar-border bg-sidebar transition-[width] duration-200 motion-reduce:transition-none lg:block",
              collapsed ? "w-[4.5rem]" : "w-64",
            )}
            data-admin-sidebar
          >
            <SidebarBody session={session} collapsed={collapsed} onToggle={toggleCollapsed} />
          </aside>

          {/* Mobile / tablet drawer: Esc closes, focus is trapped and returns to the trigger. */}
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm lg:hidden" />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 z-50 w-[min(18rem,calc(100vw-2rem))] border-r border-sidebar-border bg-sidebar focus:outline-none lg:hidden"
              data-admin-drawer
            >
              <DialogPrimitive.Title className="sr-only">
                {t("adminx.nav.label")}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("nav.closeMenu")}
                  className="absolute right-2 top-3 size-11 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </Button>
              </DialogPrimitive.Close>
              <SidebarBody
                session={session}
                collapsed={false}
                onNavigate={() => setMobileOpen(false)}
              />
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>

          <div
            className={cn(
              "transition-[padding] duration-200 motion-reduce:transition-none",
              collapsed ? "lg:pl-[4.5rem]" : "lg:pl-64",
            )}
          >
            <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-border bg-background/85 px-3 backdrop-blur-md sm:gap-3 sm:px-6">
              <DialogPrimitive.Trigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 shrink-0 text-muted-foreground hover:text-foreground lg:hidden"
                  aria-label={t("nav.openMenu")}
                  aria-expanded={mobileOpen}
                >
                  <Menu className="size-5" aria-hidden />
                </Button>
              </DialogPrimitive.Trigger>
              <div className="min-w-0 flex-1">
                <Breadcrumbs trail={trail} />
              </div>
              <EnvironmentBadge />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPaletteOpen(true)}
                className="h-10 shrink-0 gap-2 text-muted-foreground sm:w-56 sm:justify-between"
                aria-label={t("adminx.palette.open")}
                data-admin-palette-trigger
              >
                <span className="flex items-center gap-2">
                  <Search className="size-4" aria-hidden />
                  <span className="hidden sm:inline">{t("adminx.palette.short")}</span>
                </span>
                <kbd className="hidden items-center gap-0.5 rounded border border-border bg-secondary px-1.5 font-mono text-xs text-muted-foreground sm:inline-flex">
                  {isMac ? <CommandIcon className="size-3" aria-hidden /> : "Ctrl"} K
                </kbd>
              </Button>
            </header>

            <main className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
              {children}
            </main>
          </div>
        </div>
        <AdminCommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      </DialogPrimitive.Root>
    </TooltipProvider>
  );
}
