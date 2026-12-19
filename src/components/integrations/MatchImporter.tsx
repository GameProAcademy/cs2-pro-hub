/**
 * MATCH IMPORTER — app-side UI shared by the Connected Accounts page:
 *  - `useMatchImporter()`: detects the CS2 INSIGHTS — Match Importer browser extension;
 *  - `MatchImporterCard`: extension state + download/install instructions;
 *  - `GamersClubImportPanel`: imports the player's own Gamers Club demos;
 *  - `FaceitImportPanel`: sends FACEIT demos the player downloaded themselves (extension ≥ 1.1.0).
 *
 * Every state shown is a stored or observed fact: "processed" only when the existing pipeline job is
 * processed with a canonical match (shared `state.ts`), "upload confirmed" only after the existing upload
 * flow returned a job and the server linked it.
 */
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ExternalLink, Loader2, Puzzle, RefreshCw } from "lucide-react";
import { useCallback, useRef, useState } from "react";

import { ToneBadge, type BadgeTone } from "@/components/common/VisualBadges";
import {
  ImporterEnvironmentHint,
  ImporterEnvironmentNotice,
  extensionBlocked,
} from "@/components/integrations/ImporterEnvironment";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import {
  getGcImportStatus,
  linkGcDemoUpload,
  listGcImports,
  markGcAcquisitionFailed,
  reportGcMatches,
  type GcImportStatus,
  type GcImportView,
} from "@/lib/gcImport.functions";
import { demoErrorKey } from "@/components/integrations/demoErrorKey";
import { fill } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  useImportEnvironment,
  type ImportEnvironmentState,
} from "@/lib/environment/useImportEnvironment";
import { importFaceitOffer, type FaceitImportResult } from "@/lib/importer/faceit";
import { acquireGamersClubDemos, type GcAcquireEvent } from "@/lib/importer/gamersclub";
import { submitDemo } from "@/lib/pipeline/client";
import { decompressReplay } from "@/lib/steam/autoimport/decompress";
import { supportsFaceit, type FaceitOffer } from "@/lib/steam/autoimport/companion";
import type { SteamMatchState } from "@/lib/steam/autoimport/state";

/** Served by the app (scripts/package-match-importer.sh → public/downloads). */
/** Version currently PUBLISHED on the Chrome Web Store; bump only after the store approves a new one
 *  (1.1.0 adds FACEIT and is packaged in docs/match-importer/store — awaiting review). */
export const MATCH_IMPORTER_VERSION = "1.0.0";
/** Developer-mode package; kept served for old links, no longer offered in the UI. */
export const MATCH_IMPORTER_ZIP = `/downloads/cs2pro-match-importer-${MATCH_IMPORTER_VERSION}.zip`;
/** Official listing (published 2026-12-03, item id ofmepknbbknjckefipocnmgecalcdegg). */
export const MATCH_IMPORTER_STORE_URL =
  "https://chromewebstore.google.com/detail/ofmepknbbknjckefipocnmgecalcdegg";
export const GC_MATCHES_URL = "https://gamersclub.com.br/my-matches";
export const FACEIT_HOME_URL = "https://www.faceit.com/";

/** True when `a` is an older x.y.z than `b` (a newer, store-pending build is not "outdated"). */
export function versionBelow(a: string, b: string): boolean {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0);
  }
  return false;
}

/** Shared environment + extension handshake (see `useImportEnvironment`). */
export function useMatchImporter(): ImportEnvironmentState {
  return useImportEnvironment();
}

export function MatchImporterCard({
  env,
  large = false,
  onInstallClick,
}: {
  env: ImportEnvironmentState;
  /** Player Initialization: the card's own actions are the only ones on screen, so they are larger. */
  large?: boolean;
  onInstallClick?: () => void;
}) {
  const t = useT();
  const companion = env.companion;
  const blocked = extensionBlocked(env);
  const outdated = companion && versionBelow(companion.version, MATCH_IMPORTER_VERSION);
  return (
    <section
      className="surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-5"
      data-match-importer={
        blocked
          ? "unavailable"
          : companion === undefined
            ? "detecting"
            : companion
              ? "active"
              : "missing"
      }
      data-env-action={env.recommendedAction}
    >
      <span aria-hidden className="absolute left-0 top-0 h-0.5 w-14 bg-context" />
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-lg border border-context/35 bg-context/10 text-context">
          <Puzzle className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-semibold text-foreground">
            {t("importer.card.title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("importer.card.subtitle")}</p>
        </div>
        <ToneBadge
          tone={companion ? (outdated ? "attention" : "brand") : "neutral"}
          className="font-mono uppercase tracking-wider"
        >
          {blocked
            ? t("env.badge.desktopOnly")
            : companion === undefined
              ? t("importer.state.detecting")
              : companion
                ? outdated
                  ? fill(t("importer.state.outdated"), { version: companion.version })
                  : fill(t("importer.state.active"), { version: companion.version })
                : t("importer.state.missing")}
        </ToneBadge>
      </div>
      <ImporterEnvironmentNotice env={env} />
      {!blocked && companion === null ? (
        <ol
          className="mt-4 list-decimal space-y-1 pl-5 text-sm text-muted-foreground"
          data-importer-install
        >
          <li>{t("importer.store.step1")}</li>
          <li>{t("importer.store.step2")}</li>
          <li>{t("importer.store.step3")}</li>
        </ol>
      ) : null}
      {!blocked && companion === null ? (
        <p className="mt-2 text-xs text-muted-foreground" data-importer-edge>
          {t("importer.store.edge")}
        </p>
      ) : null}
      {!blocked ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {!companion || outdated ? (
            <Button asChild size={large ? "lg" : "sm"} variant={companion ? "outline" : "default"}>
              <a
                href={MATCH_IMPORTER_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onInstallClick}
                data-importer-store
              >
                <ExternalLink className="size-4" aria-hidden />
                {companion ? t("importer.store.update") : t("importer.store.cta")}
              </a>
            </Button>
          ) : null}
          {companion === null ? (
            <Button
              size={large ? "lg" : "sm"}
              variant={large ? "outline" : "ghost"}
              onClick={env.recheck}
              data-importer-recheck
            >
              <RefreshCw className="size-4" aria-hidden /> {t("env.recheck")}
            </Button>
          ) : null}
        </div>
      ) : null}
      <p className="mt-3 text-sm text-muted-foreground" data-importer-how>
        {t("importer.store.how")}
      </p>
      <p className="mt-2 text-xs text-muted-foreground">{t("importer.store.privacy")}</p>
    </section>
  );
}

const STATE_TONE: Record<SteamMatchState, BadgeTone> = {
  found: "neutral",
  no_demo: "neutral",
  demo_available: "context",
  acquisition_failed: "critical",
  queued: "attention",
  processing: "attention",
  processed: "brand",
  processing_failed: "critical",
  cancelled: "neutral",
};

const GC_ERRORS = new Set([
  "GC_LOGIN_REQUIRED",
  "GC_ACCOUNT_MISMATCH",
  "GC_STEAM_NOT_LINKED",
  "NO_VERIFIED_STEAM",
  "DISABLED",
  "TIMEOUT",
  "NOT_CONFIGURED",
]);

interface Live {
  phase: "download" | "prepare" | "upload";
  percent: number | null;
}

export function GamersClubImportPanel({ env }: { env: ImportEnvironmentState }) {
  const t = useT();
  const companion = env.companion;
  const queryClient = useQueryClient();
  const status = useQuery<GcImportStatus>({
    queryKey: ["gc-import", "status"],
    queryFn: () => getGcImportStatus(),
  });
  const list = useQuery<GcImportView[]>({
    queryKey: ["gc-import", "list"],
    queryFn: () => listGcImports(),
    enabled: Boolean(status.data?.enabled),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((m) => m.state === "queued" || m.state === "processing")
        ? 5000
        : false,
  });
  const [live, setLive] = useState<Record<string, Live>>({});
  const [last, setLast] = useState<
    | null
    | { ok: false; code: string }
    | { ok: true; found: number; submitted: number; failed: number }
  >(null);
  const busy = useRef(false);

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["gc-import"] });
  }, [queryClient]);

  const run = useMutation({
    mutationFn: async () => {
      if (!companion || busy.current) return null;
      busy.current = true;
      setLive({});
      const onEvent = (e: GcAcquireEvent) => {
        if (e.kind === "download") {
          setLive((s) => ({
            ...s,
            [e.gcMatchId]: {
              phase: "download",
              percent: e.total ? Math.round((e.received / e.total) * 100) : null,
            },
          }));
        } else if (e.kind === "prepare") {
          setLive((s) => ({
            ...s,
            [e.gcMatchId]: { phase: "prepare", percent: Math.round(e.fraction * 100) },
          }));
        } else if (e.kind === "upload") {
          setLive((s) => ({ ...s, [e.gcMatchId]: { phase: "upload", percent: e.percent } }));
        } else if (e.kind === "submitted" || e.kind === "failed") {
          setLive((s) => {
            const next = { ...s };
            delete next[e.gcMatchId];
            return next;
          });
          refresh();
        }
      };
      try {
        return await acquireGamersClubDemos({
          companion,
          report: (data) => reportGcMatches({ data }),
          bunzip: decompressReplay,
          submit: async (file, onProgress) => {
            const r = await submitDemo(file, {
              onProgress: (p) => {
                if (p.state === "uploading") onProgress(p.percent);
              },
            });
            return { jobId: r.jobId, duplicate: r.duplicate };
          },
          link: (data) => linkGcDemoUpload({ data }),
          fail: (data) => markGcAcquisitionFailed({ data }),
          onEvent,
        });
      } finally {
        busy.current = false;
        setLive({});
      }
    },
    onSuccess: (r) => {
      if (r)
        setLast(r.ok ? { ok: true, found: r.found, submitted: r.submitted, failed: r.failed } : r);
      refresh();
    },
    onError: () => setLast({ ok: false, code: "IMPORT_ERROR" }),
  });

  const s = status.data;
  if (!s) return null;
  if (!s.enabled) {
    return (
      <p className="text-sm text-muted-foreground" data-gc-import="disabled">
        {t("gcimp.disabled")}
      </p>
    );
  }
  const rows = list.data ?? [];
  return (
    <div className="space-y-3" data-gc-import="enabled">
      {s.adminPreview ? (
        <p
          className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning"
          data-gc-admin-preview
        >
          {t("gcimp.adminPreview")}
        </p>
      ) : null}
      {!s.storageReady ? (
        <p
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          data-gc-not-configured
        >
          {t("gcimp.error.NOT_CONFIGURED")}
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">{t("gcimp.how")}</p>
      <div className="flex flex-wrap gap-2">
        {!extensionBlocked(env) ? (
          <Button
            size="sm"
            onClick={() => run.mutate()}
            disabled={!companion || run.isPending || !s.steamVerified || !s.storageReady}
            data-gc-import-run
          >
            {run.isPending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Download className="size-4" aria-hidden />
            )}
            {run.isPending ? t("gcimp.running") : t("gcimp.run")}
          </Button>
        ) : null}
        <Button asChild size="sm" variant="outline">
          <a href={GC_MATCHES_URL} target="_blank" rel="noopener noreferrer">
            {t("gcimp.openGc")} <ExternalLink className="size-4" aria-hidden />
          </a>
        </Button>
      </div>
      {!s.steamVerified ? <p className="text-xs text-warning">{t("gcimp.needSteam")}</p> : null}
      <ImporterEnvironmentHint env={env} />
      {!extensionBlocked(env) && companion === null ? (
        <p className="text-xs text-muted-foreground">{t("gcimp.needExtension")}</p>
      ) : null}
      {last ? (
        <p className="text-xs text-muted-foreground" role="status" data-gc-import-result>
          {last.ok
            ? fill(t("gcimp.result"), {
                found: String(last.found),
                submitted: String(last.submitted),
                failed: String(last.failed),
              })
            : fill(
                t(
                  `gcimp.error.${GC_ERRORS.has(last.code) ? last.code : "generic"}` as TranslationKey,
                ),
                {
                  code: last.code,
                },
              )}
        </p>
      ) : null}
      {rows.length ? (
        <ul className="divide-y divide-border rounded-lg border border-border" data-gc-import-list>
          {rows.slice(0, 10).map((m) => {
            const p = live[m.gcMatchId];
            return (
              <li
                key={m.gcMatchId}
                className="flex flex-wrap items-center gap-3 px-3 py-2"
                data-gc-match={m.state}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground">
                    {m.mapName ?? t("gcimp.mapUnknown")}
                  </p>
                  <p className="font-mono text-xs text-muted-foreground">
                    #{m.gcMatchId}
                    {m.playedAt
                      ? ` · ${new Date(m.playedAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}`
                      : ""}
                    {m.result ? ` · ${m.result}` : ""}
                  </p>
                </div>
                <ToneBadge
                  tone={p ? "attention" : STATE_TONE[m.state]}
                  className="font-mono uppercase tracking-wider"
                >
                  {p
                    ? `${t(`gcimp.live.${p.phase}` as TranslationKey)}${p.percent !== null ? ` ${p.percent}%` : ""}`
                    : t(`steamimp.state.${m.state}` as TranslationKey)}
                </ToneBadge>
                {m.state === "processed" && m.matchId ? (
                  <Button asChild size="sm" variant="outline">
                    <Link to="/matches/$matchId" params={{ matchId: m.matchId }}>
                      {t("steamimp.list.matchRoom")}
                    </Link>
                  </Button>
                ) : null}
                {m.state === "acquisition_failed" && m.acquisitionError ? (
                  <p className="w-full text-xs text-destructive">
                    {fill(t(demoErrorKey(m.acquisitionError) ?? "steamimp.list.errorCode"), {
                      code: m.acquisitionError,
                    })}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{t("gcimp.empty")}</p>
      )}
    </div>
  );
}

function faceitErrorKey(code: string): TranslationKey {
  if (code === "FACEIT_OFFER_EXPIRED") return "m3.faceitimp.expired";
  if (code === "NOT_A_CS2_DEMO") return "m3.faceitimp.notDemo";
  if (code === "EXTENSION_OUTDATED") return "m3.faceitimp.outdated";
  return demoErrorKey(code) ?? "m3.faceitimp.error";
}

export function FaceitImportPanel({
  env,
  highlightOfferId,
  hideHow = false,
}: {
  env: ImportEnvironmentState;
  /** The FACEIT account card explains the steps itself (Contas conectadas, 2026-12-18). */
  hideHow?: boolean;
  /** Offer the player picked in the extension popup: listed first and marked, never auto-sent. */
  highlightOfferId?: string | undefined;
}) {
  const t = useT();
  const companion = env.companion;
  const blocked = extensionBlocked(env);
  const capable = Boolean(companion && supportsFaceit(companion.version) && companion.faceitOffers);
  const offers = useQuery<FaceitOffer[]>({
    queryKey: ["faceit-import", "offers", companion?.version ?? null],
    queryFn: () => companion!.faceitOffers!(),
    enabled: capable,
    refetchInterval: 15_000,
  });
  const [live, setLive] = useState<{ offerId: string; label: string } | null>(null);
  const [results, setResults] = useState<Record<string, FaceitImportResult>>({});
  const send = useMutation({
    mutationFn: async (offer: FaceitOffer) => {
      if (!companion) return null;
      const r = await importFaceitOffer(offer, {
        companion,
        bunzip: decompressReplay,
        submit: async (file, onProgress) => {
          const res = await submitDemo(file, {
            onProgress: (p) => {
              if (p.state === "uploading") onProgress(p.percent);
            },
          });
          return { jobId: res.jobId, duplicate: res.duplicate };
        },
        onEvent: (e) => {
          const pct =
            e.kind === "download"
              ? e.total
                ? Math.round((e.received / e.total) * 100)
                : null
              : e.kind === "prepare"
                ? Math.round(e.fraction * 100)
                : e.percent;
          setLive({
            offerId: offer.offerId,
            label: `${t(`m3.faceitimp.live.${e.kind}` as TranslationKey)}${pct !== null ? ` ${pct}%` : ""}`,
          });
        },
      });
      setResults((s) => ({ ...s, [offer.offerId]: r }));
      return r;
    },
    onSettled: () => setLive(null),
  });

  const rows = [...(offers.data ?? [])].sort(
    (a, b) => Number(b.offerId === highlightOfferId) - Number(a.offerId === highlightOfferId),
  );
  return (
    <div className="space-y-3" data-faceit-import={capable ? "enabled" : "unavailable"}>
      {hideHow ? null : <p className="text-sm text-muted-foreground">{t("m3.faceitimp.how")}</p>}
      <div className="flex flex-wrap gap-2">
        {capable ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void offers.refetch()}
            disabled={offers.isFetching}
            data-faceit-refresh
          >
            <RefreshCw className="size-4" aria-hidden /> {t("m3.faceitimp.refresh")}
          </Button>
        ) : null}
        <Button asChild size="sm" variant="outline">
          <a href={FACEIT_HOME_URL} target="_blank" rel="noopener noreferrer">
            {t("m3.faceitimp.open")} <ExternalLink className="size-4" aria-hidden />
          </a>
        </Button>
      </div>
      <ImporterEnvironmentHint env={env} />
      {!blocked && companion === null ? (
        <p className="text-xs text-muted-foreground">{t("m3.faceitimp.needExtension")}</p>
      ) : null}
      {!blocked && companion && !capable ? (
        <p className="text-xs text-warning" data-faceit-outdated>
          {t("m3.faceitimp.outdated")}
        </p>
      ) : null}
      {capable ? (
        rows.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border" data-faceit-offers>
            {rows.map((o) => {
              const r = results[o.offerId];
              const running = live?.offerId === o.offerId;
              return (
                <li
                  key={o.offerId}
                  className={cn(
                    "flex flex-wrap items-center gap-3 px-3 py-2",
                    o.offerId === highlightOfferId &&
                      "bg-primary/10 ring-1 ring-inset ring-primary/60",
                  )}
                  data-faceit-highlight={o.offerId === highlightOfferId ? "" : undefined}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">{o.fileName}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {new Date(o.at).toLocaleString(undefined, {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                      {o.size ? ` · ${(o.size / 1048576).toFixed(1)} MB` : ""}
                    </p>
                  </div>
                  {running ? (
                    <ToneBadge tone="attention" className="font-mono uppercase tracking-wider">
                      {live.label}
                    </ToneBadge>
                  ) : r?.ok ? (
                    <ToneBadge tone="brand" className="font-mono uppercase tracking-wider">
                      {r.duplicate ? t("m3.faceitimp.duplicate") : t("m3.faceitimp.sent")}
                    </ToneBadge>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => send.mutate(o)}
                      disabled={send.isPending}
                      data-faceit-send
                    >
                      {send.isPending && running ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                      ) : (
                        <Download className="size-4" aria-hidden />
                      )}
                      {t("m3.faceitimp.send")}
                    </Button>
                  )}
                  {r && !r.ok ? (
                    <p className="w-full text-xs text-destructive" role="status">
                      {fill(t(faceitErrorKey(r.code)), { code: r.code })}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground" data-faceit-empty>
            {t("m3.faceitimp.empty")}
          </p>
        )
      ) : null}
      <p className="text-xs text-muted-foreground">{t("m3.faceitimp.privacy")}</p>
    </div>
  );
}
