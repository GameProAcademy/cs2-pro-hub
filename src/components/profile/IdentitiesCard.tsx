/**
 * External player identities — READ ONLY.
 *
 * The server owns identity_status, confidence and verification. The UI never
 * offers a control that could promote an identity. The state of each account comes
 * from `getMyExternalLinks` — the same derivation the FACEIT and Steam cards use — so
 * a disconnected account can never be shown as linked here (or the reverse).
 */
import { Link } from "@tanstack/react-router";
import { Link2 } from "lucide-react";
import type { ReactNode } from "react";

import { useGamersClubLink } from "@/components/integrations/GamersClubAccountCard";

import { FaceitIcon, GamersClubMark, SteamIcon } from "@/components/brand/BrandIcons";
import { Button } from "@/components/ui/button";
import { ChartCard } from "@/components/common/ChartCard";
import { LinkStateBadge } from "@/components/identity/LinkStateBadge";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n, useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import { formatDateTime } from "@/lib/format";
import type { ExternalLinkView, ExternalPlatform } from "@/lib/identity/externalLinks";
import type { ExternalLinkState } from "@/lib/identity/linkState";
import { useExternalLinks } from "@/lib/identity/useExternalLinks";
import { cn } from "@/lib/utils";

const PLATFORM_SOURCE: Record<ExternalPlatform, string> = {
  FACEIT: "faceit",
  GAMERS_CLUB: "gamers_club",
  STEAM: "steam",
};

/** VGLX: the three providers share one framed mark (same size, frame and contrast). */
function PlatformIcon({ platform }: { platform: ExternalPlatform }) {
  const Mark =
    platform === "STEAM" ? SteamIcon : platform === "FACEIT" ? FaceitIcon : GamersClubMark;
  return (
    <span
      className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background/70"
      data-platform-icon={platform}
    >
      <Mark
        className={
          platform === "STEAM"
            ? "size-5 text-[#66c0f4]"
            : platform === "FACEIT"
              ? "size-5 text-[#ff5500]"
              : "size-5" /* official white mark, unaltered */
        }
      />
    </span>
  );
}

/** Where each platform is managed on /connected-accounts. */
const SECTION: Record<ExternalPlatform, string> = {
  STEAM: "steam-section",
  FACEIT: "faceit-section",
  GAMERS_CLUB: "gamersclub-section",
};

/** The one next step of an account, from its real state (never a promise the server can't keep). */
export function accountActionKey(
  platform: ExternalPlatform,
  state: ExternalLinkState,
  declared: boolean,
): TranslationKey {
  if (platform === "GAMERS_CLUB") return declared ? "pf2.accounts.manage" : "pf2.accounts.addLink";
  if (state === "ERROR" || state === "PENDING") return "pf2.accounts.resolve";
  return state === "NOT_LINKED" ? "pf2.accounts.connect" : "pf2.accounts.manage";
}

function StateTag({ link, declared }: { link: ExternalLinkView; declared: boolean }) {
  const t = useT();
  if (link.platform === "GAMERS_CLUB")
    return declared ? (
      // A declared link is not a verified account: say "link informed", nothing more.
      <span
        className="rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-xs font-medium text-primary"
        data-gc-link-state="declared"
      >
        {t("vgl52.gc.state.declared")}
      </span>
    ) : (
      // VGLX: no technical "blocked by source" tag; just whether it is linked.
      <LinkStateBadge state="NOT_LINKED" />
    );
  return <LinkStateBadge state={link.state} />;
}

/**
 * `embedded`: the full list of the "Contas conectadas" area, one contextual action per account.
 * `compact`: the overview's summary (mark, name and state). Same data, same badges.
 */
export function IdentitiesCard({
  embedded = false,
  compact = false,
}: { embedded?: boolean; compact?: boolean } = {}) {
  const t = useT();
  const { intlTag } = useI18n();
  const links = useExternalLinks();
  const gc = useGamersClubLink();
  const gcUrl = gc.data?.url ?? null;

  const list = links.isError ? (
    <div className="space-y-3" data-identities-error>
      <p role="status" className="text-sm text-muted-foreground">
        {t("pf2.accounts.error")}
      </p>
      <Button type="button" size="sm" variant="outline" onClick={() => void links.refetch()}>
        {t("pf2.accounts.retry")}
      </Button>
    </div>
  ) : links.isPending ? (
    <div className="space-y-2" aria-hidden data-identities-loading>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className={compact ? "h-11 w-full" : "h-20 w-full"} />
      ))}
    </div>
  ) : (
    <ul className={compact ? "space-y-2" : "space-y-3"} data-testid="identities-card">
      {links.data.map((link) => {
        const declared = link.platform === "GAMERS_CLUB" && Boolean(gcUrl);
        const name = t(`identity.source.${PLATFORM_SOURCE[link.platform]}` as TranslationKey);
        const action = accountActionKey(link.platform, link.state, declared);
        return (
          <li
            key={link.platform}
            data-platform={link.platform}
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card/40",
              compact ? "px-3 py-2" : "p-4",
            )}
          >
            <div className="flex min-w-0 flex-1 basis-40 items-center gap-3">
              <PlatformIcon platform={link.platform} />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{name}</p>
                {compact ? null : (
                  <p className="truncate text-xs text-muted-foreground">
                    {declared && gcUrl
                      ? gcUrl.replace(/^https:\/\//, "")
                      : (link.username ?? link.idMasked ?? t("identity.notConnected"))}
                  </p>
                )}
                {!compact && link.lastSyncAt ? (
                  <p className="text-xs text-muted-foreground">
                    {t("link.lastSync")}: {formatDateTime(link.lastSyncAt, intlTag)}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StateTag link={link} declared={declared} />
              {compact ? null : (
                <Button
                  asChild
                  size="sm"
                  variant={
                    action === "pf2.accounts.manage" || action === "pf2.accounts.addLink"
                      ? "outline"
                      : "default"
                  }
                  className="min-h-10"
                >
                  <Link
                    to="/connected-accounts"
                    hash={SECTION[link.platform]}
                    aria-label={`${t(action)}: ${name}`}
                    data-account-action={action.slice("pf2.accounts.".length)}
                  >
                    {t(action)}
                  </Link>
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );

  if (compact)
    return (
      <ChartCard title={t("pf2.nav.accounts")} showDemoTag={false}>
        {list}
        <Link
          to="/profile"
          search={{ tab: "accounts" }}
          className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline"
          data-overview-accounts
        >
          {t("pf2.accounts.manageAll")}
        </Link>
      </ChartCard>
    );

  const manage = (
    // VGLX: the one entry point to manage the accounts (replaces the profile shortcut card).
    <Button asChild className="mt-4 min-h-11 gap-2" data-manage-accounts>
      <Link to="/connected-accounts">
        <Link2 className="size-4" aria-hidden />
        {t("conacc.manage")}
      </Link>
    </Button>
  );
  return (
    <ChartCard
      title={t(embedded ? "vgl53.identities.title" : "profile.section.identities")}
      subtitle={t(embedded ? "pf2.accounts.desc" : "profile.section.identitiesDesc")}
      showDemoTag={false}
    >
      <div data-identities-embedded={embedded || undefined}>
        {list}
        {manage}
      </div>
    </ChartCard>
  );
}

/** What each account state proves (and does not), in plain words. */
export function AccountStatesLegend() {
  const t = useT();
  const rows: { key: string; badge: ReactNode; text: TranslationKey }[] = [
    {
      key: "verified",
      badge: <LinkStateBadge state="VERIFIED" />,
      text: "pf2.accounts.legend.verified",
    },
    {
      key: "declared",
      badge: (
        <span className="rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
          {t("vgl52.gc.state.declared")}
        </span>
      ),
      text: "pf2.accounts.legend.declared",
    },
    {
      key: "none",
      badge: <LinkStateBadge state="NOT_LINKED" />,
      text: "pf2.accounts.legend.notLinked",
    },
  ];
  return (
    <ChartCard title={t("pf2.accounts.legendTitle")} showDemoTag={false}>
      <dl className="space-y-4 text-sm" data-account-legend>
        {rows.map((r) => (
          <div key={r.key} className="space-y-2">
            <dt className="flex">{r.badge}</dt>
            <dd className="leading-relaxed text-muted-foreground">{t(r.text)}</dd>
          </div>
        ))}
      </dl>
    </ChartCard>
  );
}
