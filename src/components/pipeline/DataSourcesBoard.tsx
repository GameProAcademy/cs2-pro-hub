/**
 * VGL 5.2 (14): "Fontes de dados" as a visual board — four equal columns (Demo, FACEIT,
 * Gamers Club, Steam / Valve), each with its mark, evidence level, availability and, in the same
 * tile, the player's identity state for that source (what "Identidade do jogador" showed
 * separately). Display only: no connect buttons and no link field here (those live in Perfil).
 * Same sources (registry), same link states (useExternalLinks), same correlation summary.
 */
import type { ReactNode } from "react";

import { DemoFileIcon, FaceitIcon, GamersClubMark, SteamIcon } from "@/components/brand/BrandIcons";
import { useGamersClubLink } from "@/components/integrations/GamersClubAccountCard";
import { SteamAutoImportEntry } from "@/components/integrations/SteamAutoImport";
import { LinkStateBadge } from "@/components/identity/LinkStateBadge";
import { ToneBadge } from "@/components/common/VisualBadges";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import { confidenceLabel, correlateIdentityGraph } from "@/lib/identity/identity.correlation";
import { observationsFromLinks } from "@/lib/identity/externalLinks";
import { useExternalLinks } from "@/lib/identity/useExternalLinks";
import { describeSource } from "@/lib/sources/registry";
import { cn } from "@/lib/utils";

type Tile = "demo" | "faceit" | "gamers_club" | "steam";
const TILES: Tile[] = ["demo", "faceit", "gamers_club", "steam"];
const PLATFORM = { faceit: "FACEIT", gamers_club: "GAMERS_CLUB", steam: "STEAM" } as const;

const MARK: Record<Tile, { icon: ReactNode; tint: string }> = {
  demo: {
    icon: <DemoFileIcon className="size-7" />,
    tint: "text-primary border-primary/35 bg-primary/10",
  },
  faceit: {
    icon: <FaceitIcon className="size-7" />,
    tint: "text-[#ff5500] border-[#ff5500]/35 bg-[#ff5500]/10",
  },
  gamers_club: {
    // The official symbol is shown as supplied (white); no invented brand colour around it.
    icon: <GamersClubMark className="size-7" />,
    tint: "text-foreground border-border bg-foreground/5",
  },
  steam: {
    icon: <SteamIcon className="size-7" />,
    tint: "text-[#66c0f4] border-[#66c0f4]/35 bg-[#66c0f4]/10",
  },
};

export function DataSourcesBoard() {
  const t = useT();
  const links = useExternalLinks();
  const gc = useGamersClubLink();
  const linkViews = links.data ?? [];
  const graph = correlateIdentityGraph(observationsFromLinks(linkViews));

  const identity = (tile: Tile): ReactNode => {
    if (tile === "demo")
      return (
        <ToneBadge tone="brand" className="font-mono uppercase tracking-wider">
          {t("vgl52.sources.primary")}
        </ToneBadge>
      );
    if (tile === "gamers_club" && gc.data?.url)
      return (
        <ToneBadge
          tone="brand"
          className="font-mono uppercase tracking-wider"
          data-gc-link-state="declared"
        >
          {t("vgl52.gc.state.declared")}
        </ToneBadge>
      );
    const link = linkViews.find((l) => l.platform === PLATFORM[tile]);
    return link ? <LinkStateBadge state={link.state} /> : null;
  };
  const username = (tile: Tile): string | null => {
    if (tile === "demo") return null;
    if (tile === "gamers_club" && gc.data?.url)
      return gc.data.url.replace(/^https:\/\/(www\.)?gamersclub\.com\.br\/player\//, "");
    const link = linkViews.find((l) => l.platform === PLATFORM[tile]);
    return link?.username ?? link?.idMasked ?? null;
  };

  return (
    <div className="space-y-5" data-sources-board>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {TILES.map((tile) => {
          const d = describeSource(tile);
          const user = username(tile);
          return (
            <li
              key={tile}
              className="surface-panel vgl-grid relative isolate flex min-w-0 flex-col gap-4 overflow-hidden rounded-xl border border-border p-4"
              data-source-tile={tile}
            >
              <span aria-hidden className="absolute left-0 top-0 h-0.5 w-14 bg-primary" />
              <div className="flex items-start gap-3">
                <span
                  className={cn(
                    "flex size-12 shrink-0 items-center justify-center rounded-lg border",
                    MARK[tile].tint,
                  )}
                >
                  {MARK[tile].icon}
                </span>
                <div className="min-w-0">
                  <p className="break-words font-display text-base font-semibold text-foreground">
                    {t(`sources.source.${tile}` as TranslationKey)}
                  </p>
                  <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                    {t(`sources.quality.${d.quality}` as TranslationKey)}
                  </p>
                </div>
              </div>
              <ToneBadge
                tone={d.implemented ? "context" : "neutral"}
                className="w-fit font-mono uppercase tracking-wider"
                data-source-state={d.implemented ? "active" : "prepared"}
              >
                {d.implemented ? t("sources.state.active") : t("sources.state.prepared")}
              </ToneBadge>
              <div className="mt-auto space-y-1.5 border-t border-border pt-3">
                <p className="font-mono text-[0.68rem] uppercase tracking-[0.18em] text-muted-foreground">
                  {t("identity.title")}
                </p>
                <div className="flex flex-wrap items-center gap-2" data-source-identity={tile}>
                  {identity(tile) ?? (
                    <span className="text-xs text-muted-foreground">
                      {t("identity.notConnected")}
                    </span>
                  )}
                </div>
                {user ? (
                  <p className="truncate font-mono text-xs text-muted-foreground">{user}</p>
                ) : null}
                {/* Steam Auto-Import: rendered only when the feature is usable for this account. */}
                {tile === "steam" ? <SteamAutoImportEntry className="mt-2 w-full" /> : null}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/40 px-3 py-2">
        <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
          {t(`identity.status.${graph.status}` as TranslationKey)}
        </span>
        <span className="font-mono text-xs text-muted-foreground">
          {t("identity.confidence")}:{" "}
          {t(`identity.confidence.${confidenceLabel(graph.confidence)}` as TranslationKey)}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{t("sources.privacy")}</p>
      <p className="text-xs leading-relaxed text-muted-foreground" data-brand-trademarks>
        {t("brandx.trademarks")}
      </p>
    </div>
  );
}
