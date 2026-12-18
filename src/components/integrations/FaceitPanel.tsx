/**
 * FASE 2.2.1 — FACEIT connection card.
 *
 * Honest UI: the button only exists when the integration is actually configured,
 * every state (disconnected / connecting / connected / syncing / error /
 * duplicate account) has its own message, and no fake number is ever rendered —
 * missing FACEIT data is shown as "—", never as zero.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink, Link2Off, Loader2, RefreshCw } from "lucide-react";
import { useState, type ReactNode } from "react";

import { FaceitIcon } from "@/components/brand/BrandIcons";
import { AccountShell } from "@/components/integrations/AccountShell";
import {
  ConnectionResultDialog,
  type ConnectionResult,
} from "@/components/integrations/ConnectionResultDialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n";
import type { FaceitErrorCode } from "@/lib/faceit/faceit.errors";
import { invalidateExternalLinks } from "@/lib/identity/useExternalLinks";
import {
  disconnectFaceitConnection,
  getFaceitConnection,
  requestFaceitSync,
  setFaceitAutoSync,
  type FaceitConnectionView,
} from "@/lib/faceit.functions";
import { CapabilityList } from "@/components/integrations/CapabilityList";

/** Error code -> translation reason, mirroring the server-side callback reasons. */
function reasonFor(code: FaceitErrorCode | undefined): string {
  switch (code) {
    case "FACEIT_DUPLICATE_ACCOUNT":
      return "duplicate_account";
    case "FACEIT_CONFIGURATION_MISSING":
      return "configuration_missing";
    case "FACEIT_RATE_LIMITED":
      return "rate_limited";
    case "FACEIT_NOT_CONNECTED":
      return "not_connected";
    case "FACEIT_SYNC_IN_PROGRESS":
      return "sync_in_progress";
    case "FACEIT_TEMPORARY_ERROR":
    case "FACEIT_TIMEOUT":
    case "FACEIT_NETWORK_ERROR":
      return "temporary";
    case "FACEIT_PLAYER_NOT_FOUND":
      return "player_not_found";
    case "FACEIT_OAUTH_ACCESS_DENIED":
      return "access_denied";
    default:
      return "error";
  }
}

const DASH = "—";

function num(value: number | null | undefined): string {
  return typeof value === "number" ? String(value) : DASH;
}

export interface FaceitPanelProps {
  /** Result of the OAuth callback redirect, when the user just came back. */
  callback?: { status: "success" | "error"; reason?: string } | undefined;
  /**
   * Contas conectadas (owner request 2026-12-18): everything FACEIT lives in ONE card. The demo
   * import is passed here and shown as step 3, "full analysis with the demo (recommended)".
   */
  demoImport?: ReactNode;
}

function FaceitStep({ n, title, badge }: { n: number; title: string; badge?: string }) {
  return (
    <h3
      className="flex flex-wrap items-center gap-2 font-display text-base font-semibold text-foreground"
      data-faceit-step={n}
    >
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/10 font-mono text-xs text-primary"
      >
        {n}
      </span>
      {title}
      {badge ? (
        <span className="rounded-full bg-primary px-2 py-0.5 font-mono text-xs uppercase tracking-wider text-primary-foreground">
          {badge}
        </span>
      ) : null}
    </h3>
  );
}

export function FaceitPanel({ callback, demoImport }: FaceitPanelProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const [localReason, setLocalReason] = useState<string | null>(null);
  const [popup, setPopup] = useState<ConnectionResult | null>(null);

  const connection = useQuery<FaceitConnectionView>({
    queryKey: ["faceit", "connection"],
    queryFn: () => getFaceitConnection(),
    // While a synchronisation is running the card refreshes on its own.
    refetchInterval: (query) =>
      query.state.data?.state === "syncing" || callback?.status === "success" ? 5000 : false,
  });

  const startMutation = useMutation({
    mutationFn: async () => {
      const { startFaceitConnection } = await import("@/lib/faceit.functions");
      return startFaceitConnection();
    },
    onSuccess: (result) => {
      if (result.ok && result.authorizeUrl) {
        setLocalReason(null);
        window.location.href = result.authorizeUrl;
        return;
      }
      const failed = reasonFor(result.errorCode);
      setLocalReason(failed);
      setPopup({ platform: "faceit", status: "error", reason: failed });
    },
    onError: () => {
      setLocalReason("error");
      setPopup({ platform: "faceit", status: "error", reason: "error" });
    },
  });

  const syncMutation = useMutation({
    mutationFn: () => requestFaceitSync(),
    onSuccess: (result) => {
      setLocalReason(result.ok ? null : reasonFor(result.errorCode));
      invalidateExternalLinks(queryClient);
    },
    onError: () => setLocalReason("error"),
  });

  const disconnectMutation = useMutation({
    mutationFn: () => disconnectFaceitConnection(),
    onSuccess: () => {
      setLocalReason(null);
      invalidateExternalLinks(queryClient);
    },
    onError: () => setLocalReason("error"),
  });

  const [autoError, setAutoError] = useState(false);
  const autoMutation = useMutation({
    mutationFn: (enabled: boolean) => setFaceitAutoSync({ data: { enabled } }),
    onSuccess: (result) => {
      setAutoError(!result.ok);
      invalidateExternalLinks(queryClient);
    },
    onError: () => setAutoError(true),
  });

  const data = connection.data;
  const state = data?.state ?? "disconnected";
  const busy = startMutation.isPending || syncMutation.isPending || disconnectMutation.isPending;
  const reason =
    localReason ?? (callback?.status === "error" ? (callback.reason ?? "error") : null);

  return (
    <>
      <ConnectionResultDialog result={popup} onClose={() => setPopup(null)} />
      <AccountShell
        id="faceit-account"
        platform="faceit"
        mark={<FaceitIcon className="size-6" />}
        title={t("faceit.title")}
        subtitle={t("faceit.subtitle")}
      >
        <div className="space-y-5">
          <FaceitStep n={1} title={t("faceitcard.why.title")} />
          <p className="text-sm leading-relaxed text-muted-foreground">{t("faceit.notice")}</p>
          <CapabilityList kind="faceit" />

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-border/70 px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
              {t(`faceit.state.${state}`)}
            </span>
            {data?.nickname ? (
              <span className="text-sm font-medium text-foreground">{data.nickname}</span>
            ) : null}
            {data?.profileUrl ? (
              <a
                href={data.profileUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                {t("faceit.openProfile")}
                <ExternalLink className="size-3" aria-hidden />
              </a>
            ) : null}
          </div>

          {callback?.status === "success" ? (
            <p className="text-sm text-foreground">{t("faceit.success")}</p>
          ) : null}

          {reason ? (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t(`faceit.reason.${reason}` as Parameters<typeof t>[0])}
            </p>
          ) : null}

          {data && !data.oauthReady ? (
            <p className="text-sm text-muted-foreground">{t("faceit.configHint")}</p>
          ) : null}
          {data?.oauthReady && !data.dataApiReady ? (
            <p className="text-sm text-muted-foreground">{t("faceit.dataApiMissing")}</p>
          ) : null}

          {!data?.connected ? (
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => startMutation.mutate()}
                disabled={busy || !data?.oauthReady || connection.isLoading}
              >
                {startMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <FaceitIcon className="size-4" />
                )}
                {t("faceit.connect")}
              </Button>
            </div>
          ) : null}

          <div className="border-t border-border/60 pt-5">
            <FaceitStep n={2} title={t("faceitcard.auto.title")} />
          </div>
          {/* VGL 5.2 (12): the "Partidas FACEIT" explanation lives here now (that card left the
            profile; imported matches are listed in Minhas Partidas with the FACEIT tag). */}
          <p className="text-sm leading-relaxed text-muted-foreground" data-faceit-matches-note>
            {t("vgl5.faceit.description")}
          </p>

          {data?.connected ? (
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Field label={t("faceit.level")} value={num(data.skillLevel)} />
              <Field label={t("faceit.elo")} value={num(data.faceitElo)} />
              <Field label={t("faceit.region")} value={data.region ?? DASH} />
              <Field label={t("faceit.country")} value={data.country ?? DASH} />
              <Field label={t("faceit.matches")} value={String(data.syncedMatches)} />
              <Field
                label={t("faceit.lastSync")}
                value={
                  data.lastSyncAt ? new Date(data.lastSyncAt).toLocaleString() : t("faceit.never")
                }
              />
            </dl>
          ) : null}

          {data?.currentJob ? (
            <div className="rounded-lg border border-border/60 bg-muted/20 p-3 text-xs text-muted-foreground">
              <p className="font-mono uppercase tracking-[0.16em]">
                {t("faceit.jobStatus")}: {data.currentJob.status}
              </p>
              <p className="mt-1">
                {t("faceit.matchesFound")}: {num(data.currentJob.matchesFound)} ·{" "}
                {t("faceit.matchesNew")}: {num(data.currentJob.matchesNew)} ·{" "}
                {t("faceit.matchesUpdated")}: {num(data.currentJob.matchesUpdated)}
              </p>
            </div>
          ) : null}

          {data?.connected ? (
            <AutoSyncControl
              value={autoMutation.isPending ? (autoMutation.variables ?? null) : data.autoSync}
              busy={autoMutation.isPending}
              error={autoError}
              onChange={(v) => autoMutation.mutate(v)}
            />
          ) : null}

          <div className="flex flex-wrap gap-2">
            {!data?.connected ? null : (
              <>
                <Button
                  onClick={() => syncMutation.mutate()}
                  disabled={busy || state === "syncing" || !data.dataApiReady}
                >
                  {syncMutation.isPending || state === "syncing" ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <RefreshCw className="size-4" aria-hidden />
                  )}
                  {state === "syncing" ? t("faceit.syncing") : t("faceit.sync")}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => disconnectMutation.mutate()}
                  disabled={busy}
                >
                  <Link2Off className="size-4" aria-hidden />
                  {t("faceit.disconnect")}
                </Button>
              </>
            )}
          </div>

          {demoImport ? (
            <section
              className="space-y-3 border-t border-border/60 pt-5"
              aria-labelledby="faceit-demo-step"
              data-faceit-demo-import
            >
              <div id="faceit-demo-step">
                <FaceitStep
                  n={3}
                  title={t("faceitcard.demo.title")}
                  badge={t("faceitcard.demo.recommended")}
                />
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("faceitcard.demo.body")}
              </p>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                <li>{t("faceitcard.demo.step1")}</li>
                <li>{t("faceitcard.demo.step2")}</li>
                <li>{t("faceitcard.demo.step3")}</li>
                <li>{t("faceitcard.demo.step4")}</li>
              </ol>
              {demoImport}
            </section>
          ) : null}

          <p className="text-xs leading-relaxed text-muted-foreground">{t("faceit.limits")}</p>
        </div>
      </AccountShell>
    </>
  );
}

/**
 * VGL 5.1 — automatic FACEIT import. Undecided (null): an explicit choice, nothing runs until the
 * player picks. Decided: a switch, changeable at any time.
 */
function AutoSyncControl({
  value,
  busy,
  error,
  onChange,
}: {
  value: boolean | null;
  busy: boolean;
  error: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const t = useT();
  return (
    <section
      className="rounded-lg border border-border bg-background/40 p-4"
      aria-labelledby="faceit-auto-sync-title"
      data-faceit-auto-sync={value === null ? "unset" : value ? "on" : "off"}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="faceit-auto-sync-title" className="text-sm font-semibold text-foreground">
          {t("vgl51.faceit.auto.title")}
        </h3>
        {value !== null ? (
          <label className="flex items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">
              {value ? t("vgl51.faceit.auto.on") : t("vgl51.faceit.auto.off")}
            </span>
            <Switch
              checked={value}
              disabled={busy}
              onCheckedChange={onChange}
              aria-label={t("vgl51.faceit.auto.title")}
            />
          </label>
        ) : null}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {t("vgl51.faceit.auto.explain")}
      </p>
      {value === null ? (
        <div className="mt-3 space-y-2" data-faceit-auto-sync-choice>
          <p className="text-sm text-foreground">{t("vgl51.faceit.auto.choose")}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => onChange(true)}>
              {t("vgl51.faceit.auto.enable")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onChange(false)}
            >
              {t("vgl51.faceit.auto.keepManual")}
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {t("vgl51.faceit.auto.error")}
        </p>
      ) : null}
    </section>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 text-sm text-foreground">{value}</dd>
    </div>
  );
}
