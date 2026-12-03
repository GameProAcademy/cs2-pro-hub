/**
 * Connected Accounts — ONE source for "which platforms are connected", shared by the sidebar button
 * and the page's status panel, so they can never disagree.
 *
 *  - Steam / FACEIT: connected only when the existing external-link view says the link is PROVEN
 *    (OpenID / OAuth) — `isProvenLink`.
 *  - Gamers Club: there is no Gamers Club login; it counts as "linked (declared)" when the player saved
 *    his public profile link — never because a GC session happens to be open in the browser.
 */
import { Link } from "@tanstack/react-router";
import { Link2 } from "lucide-react";

import { FaceitIcon, GamersClubMark, SteamIcon } from "@/components/brand/BrandIcons";
import { useGamersClubLink } from "@/components/integrations/GamersClubAccountCard";
import { ToneBadge } from "@/components/common/VisualBadges";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import { fill } from "@/lib/format";
import { isProvenLink } from "@/lib/identity/linkState";
import { useExternalLinks } from "@/lib/identity/useExternalLinks";
import type { Companion } from "@/lib/steam/autoimport/companion";
import { cn } from "@/lib/utils";

export type PlatformId = "steam" | "gamersclub" | "faceit";

export interface PlatformConnection {
  id: PlatformId;
  label: string;
  connected: boolean;
  /** i18n key of the short textual state (never color alone). */
  stateKey: TranslationKey;
  lastSyncAt: string | null;
}

/** Pure: the platform list from the link view + the declared GC link (tested). */
export function derivePlatformConnections(
  links: Array<{ platform: string; state: string; lastSyncAt: string | null }> | undefined,
  gcLinkUrl: string | null | undefined,
): PlatformConnection[] {
  const of = (p: string) => links?.find((l) => l.platform === p);
  const steam = of("STEAM");
  const faceit = of("FACEIT");
  const steamOk = steam ? isProvenLink(steam.state as Parameters<typeof isProvenLink>[0]) : false;
  const faceitOk = faceit
    ? isProvenLink(faceit.state as Parameters<typeof isProvenLink>[0])
    : false;
  return [
    {
      id: "steam",
      label: "Steam",
      connected: steamOk,
      stateKey: steamOk ? "conacc.state.connected" : "conacc.state.notConnected",
      lastSyncAt: steam?.lastSyncAt ?? null,
    },
    {
      id: "gamersclub",
      label: "Gamers Club",
      connected: Boolean(gcLinkUrl),
      stateKey: gcLinkUrl ? "conacc.state.declared" : "conacc.state.notConnected",
      lastSyncAt: null,
    },
    {
      id: "faceit",
      label: "FACEIT",
      connected: faceitOk,
      stateKey: faceitOk ? "conacc.state.connected" : "conacc.state.notConnected",
      lastSyncAt: faceit?.lastSyncAt ?? null,
    },
  ];
}

export function usePlatformConnections() {
  const links = useExternalLinks();
  const gc = useGamersClubLink();
  return {
    isLoading: links.isLoading || gc.isLoading,
    platforms: derivePlatformConnections(links.data, gc.data?.url ?? null),
  };
}

export function PlatformLogo({
  id,
  connected,
  className,
}: {
  id: PlatformId;
  connected: boolean;
  className?: string;
}) {
  const Mark = id === "steam" ? SteamIcon : id === "faceit" ? FaceitIcon : GamersClubMark;
  const color = id === "steam" ? "text-[#66c0f4]" : id === "faceit" ? "text-[#ff5500]" : "";
  return (
    <Mark
      className={cn(
        "size-4 shrink-0 transition",
        connected ? color : "opacity-45 grayscale",
        id === "gamersclub" && !connected && "brightness-75",
        className,
      )}
      data-platform-logo={id}
      data-connected={connected ? "1" : "0"}
    />
  );
}

/** Sidebar entry ("Conectar Contas") — logos colored when connected, gray when not, plus text. */
export function ConnectedAccountsButton({
  onNavigate,
  active,
}: {
  onNavigate?: (() => void) | undefined;
  active: boolean;
}) {
  const t = useT();
  const { platforms } = usePlatformConnections();
  const connected = platforms.filter((p) => p.connected).length;
  const description = platforms.map((p) => `${p.label}: ${t(p.stateKey)}`).join(" · ");
  return (
    <Button
      asChild
      variant="outline"
      size="sm"
      className={cn("mt-1 w-full justify-start gap-2 px-2", active && "border-primary/50")}
      data-nav-connected-accounts
    >
      <Link
        to="/connected-accounts"
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        aria-label={`${t("conacc.nav")} — ${description}`}
        title={description}
      >
        <Link2 className="size-3.5" aria-hidden />
        <span className="truncate">{t("conacc.nav")}</span>
        <span className="ml-auto flex items-center gap-1" aria-hidden>
          {platforms.map((p) => (
            <PlatformLogo key={p.id} id={p.id} connected={p.connected} className="size-3.5" />
          ))}
        </span>
        <span className="sr-only">
          {fill(t("conacc.navCount"), { n: String(connected), total: "3" })}
        </span>
      </Link>
    </Button>
  );
}

/** Page status panel: connected / available / overall / last real sync / extension. */
export function ConnectedAccountsSummary({
  companion,
  desktopOnly = false,
}: {
  companion: Companion | null | undefined;
  /** This window cannot use the extension (phone, tablet, app window without a bridge…). */
  desktopOnly?: boolean;
}) {
  const t = useT();
  const { platforms } = usePlatformConnections();
  const connected = platforms.filter((p) => p.connected).length;
  const lastSync = platforms
    .map((p) => p.lastSyncAt)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1);
  const overall: TranslationKey =
    connected === platforms.length
      ? "conacc.overall.all"
      : connected === 0
        ? "conacc.overall.none"
        : "conacc.overall.partial";
  return (
    <section
      className="surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-5"
      data-connected-summary
    >
      <span aria-hidden className="absolute left-0 top-0 h-0.5 w-14 bg-primary" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {t("conacc.summary.connected")}
          </p>
          <p className="font-display text-3xl font-semibold text-foreground" data-summary-connected>
            {connected}
            <span className="text-lg text-muted-foreground">/{platforms.length}</span>
          </p>
        </div>
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {t("conacc.summary.overall")}
          </p>
          <p className="mt-1 text-sm font-semibold text-foreground">{t(overall)}</p>
        </div>
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {t("conacc.summary.lastSync")}
          </p>
          <p className="mt-1 text-sm text-foreground">
            {lastSync
              ? new Date(lastSync).toLocaleString(undefined, {
                  dateStyle: "short",
                  timeStyle: "short",
                })
              : t("conacc.summary.noSync")}
          </p>
        </div>
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {t("conacc.summary.extension")}
          </p>
          <p className="mt-1 text-sm text-foreground">
            {desktopOnly
              ? t("env.badge.desktopOnly")
              : companion === undefined
                ? t("importer.state.detecting")
                : companion
                  ? fill(t("importer.state.active"), { version: companion.version })
                  : t("importer.state.missing")}
          </p>
        </div>
      </div>
      <ul className="mt-4 flex flex-wrap gap-2" aria-label={t("conacc.summary.platforms")}>
        {platforms.map((p) => (
          <li key={p.id}>
            <ToneBadge
              tone={p.connected ? "brand" : "neutral"}
              className="gap-1.5 font-mono uppercase tracking-wider"
              data-summary-platform={p.id}
              data-connected={p.connected ? "1" : "0"}
            >
              <PlatformLogo id={p.id} connected={p.connected} className="size-3.5" />
              {p.label} · {t(p.stateKey)}
            </ToneBadge>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Compact card for the Profile page: integrations are managed on their own page now. */
export function ConnectedAccountsShortcut() {
  const t = useT();
  const { platforms } = usePlatformConnections();
  return (
    <section
      className="surface-panel vgl-grid relative isolate flex flex-wrap items-center gap-4 overflow-hidden rounded-xl border border-border p-5"
      data-profile-connected-shortcut
    >
      <span aria-hidden className="absolute left-0 top-0 h-0.5 w-14 bg-primary" />
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-base font-semibold text-foreground">
          {t("conacc.title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("conacc.shortcut")}</p>
        <ul className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
          {platforms.map((p) => (
            <li key={p.id} className="flex items-center gap-1.5">
              <PlatformLogo id={p.id} connected={p.connected} />
              {p.label}: {t(p.stateKey)}
            </li>
          ))}
        </ul>
      </div>
      <Button asChild>
        <Link to="/connected-accounts">{t("conacc.manage")}</Link>
      </Button>
    </section>
  );
}
