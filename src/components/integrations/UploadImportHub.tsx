/**
 * MATCH IMPORTER 2.0 — compact import area on /upload (replaces the "Como funciona" rail).
 *
 * Three platform cards (Steam, Gamers Club, FACEIT) with the extension check and, for FACEIT, the
 * count of demos ready. "Importar" opens the EXISTING import panels in a dialog (the same ones used
 * on Contas Conectadas — one shared layer, no second upload path): the player picks and clicks
 * "send" there, and the demo goes through the normal pipeline (`submitDemo` → SHA-256 → dedup →
 * upload → job). The extension popup lands here with `?import=<platform>[&offer=<id>]`, which only
 * opens the right dialog and marks the offer; nothing is sent without the player's click.
 */
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Puzzle } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { FaceitIcon, GamersClubMark, SteamIcon } from "@/components/brand/BrandIcons";
import { ToneBadge } from "@/components/common/VisualBadges";
import { extensionBlocked } from "@/components/integrations/ImporterEnvironment";
import {
  FaceitImportPanel,
  GamersClubImportPanel,
  MATCH_IMPORTER_STORE_URL,
  MatchImporterCard,
  useMatchImporter,
} from "@/components/integrations/MatchImporter";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import { fill } from "@/lib/format";
import { supportsFaceit, type FaceitOffer } from "@/lib/steam/autoimport/companion";
import { getSteamAutoImportStatus, type SteamImportStatus } from "@/lib/steamAutoImport.functions";
import { cn } from "@/lib/utils";

export type ImportPlatform = "steam" | "gamersclub" | "faceit";
export const IMPORT_PLATFORMS: readonly ImportPlatform[] = ["steam", "gamersclub", "faceit"];

const tk = (k: string) => k as TranslationKey;

function PlatformCard({
  id,
  icon,
  name,
  desc,
  status,
  focused,
  action,
}: {
  id: ImportPlatform;
  icon: ReactNode;
  name: string;
  desc: string;
  status?: ReactNode;
  focused: boolean;
  action: ReactNode;
}) {
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-lg border border-border bg-background/40 p-3 transition-colors",
        focused && "border-primary/70 bg-primary/5",
      )}
      data-import-platform={id}
      data-import-focused={focused ? "" : undefined}
    >
      <span
        className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-card"
        aria-hidden
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
          {name}
          {status}
        </p>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
      {action}
    </li>
  );
}

export function UploadImportHub({
  focus,
  offer,
}: {
  focus?: ImportPlatform | undefined;
  offer?: string | undefined;
}) {
  const t = useT();
  const env = useMatchImporter();
  const companion = env.companion;
  const blocked = extensionBlocked(env);
  const [open, setOpen] = useState<ImportPlatform | null>(null);

  // The popup's choice opens the matching dialog once the extension answered (never sends).
  useEffect(() => {
    if (focus && focus !== "steam" && companion) setOpen((cur) => cur ?? focus);
  }, [focus, companion]);

  const faceitCapable = Boolean(
    companion && supportsFaceit(companion.version) && companion.faceitOffers,
  );
  // Same cache entry as FaceitImportPanel, so the count and the list never disagree.
  const offers = useQuery<FaceitOffer[]>({
    queryKey: ["faceit-import", "offers", companion?.version ?? null],
    queryFn: () => companion!.faceitOffers!(),
    enabled: faceitCapable,
    refetchInterval: 15_000,
  });
  const steam = useQuery<SteamImportStatus>({
    queryKey: ["steam-import", "status"],
    queryFn: () => getSteamAutoImportStatus(),
    staleTime: 60_000,
  });

  const ready = offers.data?.length ?? 0;
  const extState = blocked
    ? "unavailable"
    : companion === undefined
      ? "detecting"
      : companion
        ? "active"
        : "missing";

  const importButton = (p: ImportPlatform) =>
    p === "steam" ? (
      <Button asChild size="sm" variant={focus === "steam" ? "default" : "outline"}>
        {steam.data?.enabled ? (
          <Link to="/steam-import" data-import-open="steam">
            {t(tk("m3.imp.import"))}
          </Link>
        ) : (
          <Link to="/connected-accounts" data-import-open="steam">
            {t(tk("m3.imp.steam.connect"))}
          </Link>
        )}
      </Button>
    ) : (
      <Button
        size="sm"
        variant={focus === p ? "default" : "outline"}
        onClick={() => setOpen(p)}
        disabled={blocked || !companion}
        data-import-open={p}
      >
        {t(tk("m3.imp.import"))}
        <ChevronRight className="size-4" aria-hidden />
      </Button>
    );

  return (
    <section
      className="surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-4"
      data-upload-import-hub
      data-import-extension={extState}
    >
      <span aria-hidden className="absolute left-0 top-0 h-0.5 w-14 bg-primary" />
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/35 bg-primary/10 text-primary">
          <Puzzle className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-semibold uppercase tracking-wide text-foreground">
            {t(tk("m3.imp.title"))}
          </h2>
          <p className="text-xs text-muted-foreground">{t(tk("m3.imp.subtitle"))}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2" data-import-extension-state>
        <ToneBadge
          tone={extState === "active" ? "brand" : "neutral"}
          className="font-mono uppercase tracking-wider"
        >
          {extState === "unavailable"
            ? t("env.badge.desktopOnly")
            : extState === "detecting"
              ? t("importer.state.detecting")
              : extState === "active"
                ? fill(t("importer.state.active"), { version: companion!.version })
                : t("importer.state.missing")}
        </ToneBadge>
        {extState === "missing" ? (
          <Button asChild size="sm" variant="outline">
            <a
              href={MATCH_IMPORTER_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-import-install
            >
              {t(tk("m3.imp.install"))}
            </a>
          </Button>
        ) : null}
      </div>
      {extState === "unavailable" ? (
        <p className="mt-2 text-xs text-muted-foreground">{t(tk("m3.imp.desktopOnly"))}</p>
      ) : null}
      {focus ? (
        <p
          className="mt-3 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-xs text-foreground"
          data-import-from-extension
        >
          {t(tk("m3.imp.fromExtension"))}
        </p>
      ) : null}

      <ul className="mt-3 space-y-2">
        <PlatformCard
          id="steam"
          icon={<SteamIcon className="size-4" />}
          name="Steam"
          desc={t(tk("m3.imp.steam.desc"))}
          focused={focus === "steam"}
          action={importButton("steam")}
        />
        <PlatformCard
          id="gamersclub"
          icon={<GamersClubMark className="size-4" />}
          name="Gamers Club"
          desc={t(tk("m3.imp.gc.desc"))}
          focused={focus === "gamersclub"}
          action={importButton("gamersclub")}
        />
        <PlatformCard
          id="faceit"
          icon={<FaceitIcon className="size-4" />}
          name="FACEIT"
          desc={t(tk("m3.imp.faceit.desc"))}
          status={
            ready ? (
              <ToneBadge
                tone="brand"
                className="font-mono"
                data-import-faceit-ready={String(ready)}
              >
                {fill(t(tk("m3.imp.faceit.ready")), { n: ready })}
              </ToneBadge>
            ) : null
          }
          focused={focus === "faceit"}
          action={importButton("faceit")}
        />
      </ul>

      <Dialog open={open !== null} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogContent
          className="flex max-h-[92dvh] w-[calc(100vw-1rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-xl p-0 sm:w-full"
          data-import-dialog={open ?? ""}
        >
          <DialogHeader className="border-b border-border px-5 py-4 text-left">
            <DialogTitle className="font-display text-lg uppercase tracking-wide">
              {open === "faceit" ? "FACEIT" : "Gamers Club"}
            </DialogTitle>
            <DialogDescription>{t(tk("m3.imp.dialogHint"))}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
            {open === "faceit" ? (
              <FaceitImportPanel env={env} highlightOfferId={offer} />
            ) : open === "gamersclub" ? (
              <GamersClubImportPanel env={env} />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
      {/* Kept reachable for players without the extension: the full card with store steps. */}
      {extState === "missing" ? (
        <details className="mt-3 text-xs text-muted-foreground" data-import-help>
          <summary className="cursor-pointer select-none">{t("importer.card.title")}</summary>
          <div className="mt-2">
            <MatchImporterCard env={env} />
          </div>
        </details>
      ) : null}
    </section>
  );
}
