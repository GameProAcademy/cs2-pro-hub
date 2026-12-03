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

import { useGamersClubLink } from "@/components/integrations/GamersClubAccountCard";

import { FaceitIcon, GamersClubMark, SteamIcon } from "@/components/brand/BrandIcons";
import { Button } from "@/components/ui/button";
import { ChartCard } from "@/components/common/ChartCard";
import { LinkStateBadge } from "@/components/identity/LinkStateBadge";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import type { ExternalPlatform } from "@/lib/identity/externalLinks";
import { useExternalLinks } from "@/lib/identity/useExternalLinks";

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

/**
 * VGL 5.3 (5): `embedded` renders the list inside another card (the profile's Identity card,
 * under "Salvar alterações") with "Contas externas ligadas à sua conta." as its title.
 */
export function IdentitiesCard({ embedded = false }: { embedded?: boolean } = {}) {
  const t = useT();
  const links = useExternalLinks();
  const gc = useGamersClubLink();
  const gcUrl = gc.data?.url ?? null;

  const list = (
    <>
      <ul className="space-y-2" data-testid="identities-card">
        {(links.data ?? []).map((link) => (
          <li
            key={link.platform}
            data-platform={link.platform}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card/40 px-3 py-2.5"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <PlatformIcon platform={link.platform} />
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  {t(`identity.source.${PLATFORM_SOURCE[link.platform]}` as TranslationKey)}
                </p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {link.platform === "GAMERS_CLUB" && gcUrl
                    ? gcUrl.replace(/^https:\/\//, "")
                    : (link.username ?? link.idMasked ?? t("identity.notConnected"))}
                </p>
                {link.lastSyncAt ? (
                  <p className="text-xs text-muted-foreground">
                    {t("link.lastSync")}: {new Date(link.lastSyncAt).toLocaleString()}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {link.platform === "GAMERS_CLUB" && gcUrl ? (
                // A declared link is not a verified account: say "link informed", nothing more.
                <span
                  className="rounded-md border border-primary/30 bg-primary/10 px-2 py-1 font-mono text-xs uppercase tracking-wider text-primary"
                  data-gc-link-state="declared"
                >
                  {t("vgl52.gc.state.declared")}
                </span>
              ) : link.platform === "GAMERS_CLUB" ? (
                // VGLX: no technical "blocked by source" tag; just whether it is linked.
                <LinkStateBadge state="NOT_LINKED" />
              ) : (
                <LinkStateBadge state={link.state} />
              )}
            </div>
          </li>
        ))}
      </ul>

      {/* VGLX: the one entry point to manage the accounts (replaces the profile shortcut card). */}
      <div className="mt-4">
        <Button asChild className="gap-2" data-manage-accounts>
          <Link to="/connected-accounts">
            <Link2 className="size-4" aria-hidden />
            {t("conacc.manage")}
          </Link>
        </Button>
      </div>
    </>
  );
  if (embedded)
    return (
      <section aria-labelledby="profile-external-accounts" data-identities-embedded>
        <h3
          id="profile-external-accounts"
          className="mb-3 font-display text-base font-semibold text-foreground"
        >
          {t("vgl53.identities.title")}
        </h3>
        {list}
      </section>
    );
  return (
    <ChartCard
      title={t("profile.section.identities")}
      subtitle={t("profile.section.identitiesDesc")}
      showDemoTag={false}
    >
      {list}
    </ChartCard>
  );
}
