/**
 * STEAM AUTO-IMPORT 2.0 — the player's import page (connection, sync state, discovered matches).
 *
 * Honest UI: every badge maps to a stored fact (see `steam/autoimport/state.ts`). A match is
 * "processed" only when the existing pipeline job says so and produced a canonical match; a demo
 * is "available" only when the player's own Steam page listed a replay. Codes are never shown in
 * full: the authorization code field is a password field cleared after submit, share codes are
 * masked by the server.
 */
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Unplug,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { SteamIcon } from "@/components/brand/BrandIcons";
import { ToneBadge, type BadgeTone } from "@/components/common/VisualBadges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Switch } from "@/components/ui/switch";
import { MATCH_IMPORTER_STORE_URL } from "@/components/integrations/MatchImporter";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import {
  ImporterEnvironmentHint,
  extensionBlocked,
} from "@/components/integrations/ImporterEnvironment";
import { useImportEnvironment } from "@/lib/environment/useImportEnvironment";
import { submitDemo } from "@/lib/pipeline/client";
import { acquireSteamDemos, type AcquireEvent } from "@/lib/steam/autoimport/acquire";
import type { Companion } from "@/lib/steam/autoimport/companion";
import { decompressReplay } from "@/lib/steam/autoimport/decompress";
import {
  steamCodesState,
  steamExtensionState,
  type SteamCodesState,
  type SteamExtensionState,
} from "@/lib/steam/autoimport/methods";
import { isShareCode } from "@/lib/steam/autoimport/shareCode";
import type { SteamMatchState } from "@/lib/steam/autoimport/state";
import { getSteamDiagnostics } from "@/lib/steam.functions";
import {
  connectSteamMatchHistory,
  getSteamAutoImportStatus,
  linkSteamDemoUpload,
  listSteamDiscoveredMatches,
  markSteamAcquisitionFailed,
  reportSteamGcpdMatches,
  revokeSteamMatchHistory,
  setSteamAutoSync,
  syncSteamMatchHistoryNow,
  type SteamImportStatus,
  type SteamMatchView,
} from "@/lib/steamAutoImport.functions";
import { demoErrorKey } from "@/components/integrations/demoErrorKey";
import { fill } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Valve's official page with both codes ("Access to Your Match History"). */
export const STEAM_CODES_URL =
  "https://help.steampowered.com/wizard/HelpWithGameIssue/?appid=730&issueid=128";
const GCPD_URL = "https://steamcommunity.com/my/gcpd/730?tab=matchhistorypremier";
const AUTH_CODE_RE = /^[A-Za-z0-9]{4}-[A-Za-z0-9]{5}-[A-Za-z0-9]{4}$/;
const AUTO_ACQUIRE_KEY = "cs2pro.steamimport.lastAutoAcquire";
const AUTO_ACQUIRE_EVERY_MS = 15 * 60 * 1000;
const DASH = "—";
const ACQ_ERRORS = new Set([
  "STEAM_LOGIN_REQUIRED",
  "STEAM_PAGE_UNREADABLE",
  "STEAM_ID_UNKNOWN",
  "STEAM_ACCOUNT_MISMATCH",
  "NO_VERIFIED_STEAM",
  "DISABLED",
  "TIMEOUT",
]);
function acqErrorKey(code: string): string {
  return ACQ_ERRORS.has(code) ? code : "generic";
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

function useDateTime() {
  return useCallback((iso: string | null) => {
    if (!iso) return DASH;
    const d = new Date(iso);
    return Number.isFinite(d.getTime())
      ? d.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })
      : DASH;
  }, []);
}

/* ----------------------------------------------------------------- building blocks */

function Panel({
  children,
  className,
  ...rest
}: { children: ReactNode; className?: string } & Record<`data-${string}`, string>) {
  return (
    <section
      className={cn(
        "surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-5",
        className,
      )}
      {...rest}
    >
      <span aria-hidden className="absolute left-0 top-0 h-0.5 w-14 bg-primary" />
      {children}
    </section>
  );
}

function StepHeader({
  n,
  title,
  done,
  current,
}: {
  n: number;
  title: string;
  done: boolean;
  current: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-md border font-mono text-sm",
          done
            ? "border-primary/40 bg-primary/15 text-primary"
            : current
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border text-muted-foreground",
        )}
        aria-hidden
      >
        {done ? <CheckCircle2 className="size-4" /> : n}
      </span>
      <h3 className="font-display text-base font-semibold text-foreground">{title}</h3>
    </div>
  );
}

/** Our own schematic of Valve's code box: where each code is, no Valve artwork. */
function CodesSchematic() {
  const t = useT();
  return (
    <figure
      className="rounded-lg border border-border bg-background/60 p-4 font-mono text-xs"
      aria-label={t("steamimp.schematic.aria")}
      data-steam-codes-schematic
    >
      <p className="mb-2 text-xs uppercase tracking-[0.18em] text-context">
        {t("steamimp.schematic.section")}
      </p>
      <div className="space-y-2">
        <div className="rounded-md border border-dashed border-border-strong px-3 py-2">
          <p className="text-muted-foreground">{t("steamimp.schematic.authLabel")}</p>
          <p className="text-foreground">XXXX-XXXXX-XXXX</p>
          <p className="mt-1 text-muted-foreground">{t("steamimp.schematic.authHint")}</p>
        </div>
        <div className="rounded-md border border-dashed border-border-strong px-3 py-2">
          <p className="text-muted-foreground">{t("steamimp.schematic.tokenLabel")}</p>
          <p className="break-all text-foreground">CSGO-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX</p>
        </div>
      </div>
    </figure>
  );
}

function FieldStatus({ state }: { state: "empty" | "valid" | "invalid" }) {
  const t = useT();
  if (state === "empty") return null;
  return state === "valid" ? (
    <span className="flex items-center gap-1 text-xs text-primary" data-field-state="valid">
      <CheckCircle2 className="size-3.5" aria-hidden /> {t("steamimp.field.valid")}
    </span>
  ) : (
    <span className="flex items-center gap-1 text-xs text-destructive" data-field-state="invalid">
      <AlertTriangle className="size-3.5" aria-hidden /> {t("steamimp.field.invalid")}
    </span>
  );
}

/* ----------------------------------------------------------------- connect form */

function ConnectForm({ onDone, reconnect }: { onDone: () => void; reconnect: boolean }) {
  const t = useT();
  const [knownCode, setKnownCode] = useState("");
  const [authCode, setAuthCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const knownState = !knownCode.trim()
    ? "empty"
    : isShareCode(knownCode.trim())
      ? "valid"
      : "invalid";
  const authState = !authCode.trim()
    ? "empty"
    : AUTH_CODE_RE.test(authCode.trim())
      ? "valid"
      : "invalid";

  const connect = useMutation({
    mutationFn: () =>
      connectSteamMatchHistory({
        data: { authCode: authCode.trim(), knownCode: knownCode.trim() },
      }),
    onSuccess: (r) => {
      if (r.ok) {
        setError(null);
        onDone();
      } else setError(r.reason);
    },
    onError: () => setError("STEAM_UNAVAILABLE"),
    // The secret never outlives the request in this page.
    onSettled: () => setAuthCode(""),
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (knownState === "valid" && authState === "valid") connect.mutate();
      }}
      data-steam-connect-form
    >
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>{t("steamimp.connect.howto1")}</li>
        <li>{t("steamimp.connect.howto2")}</li>
        <li>{t("steamimp.connect.howto3")}</li>
      </ol>
      <Button asChild variant="outline" className="w-full sm:w-auto">
        <a href={STEAM_CODES_URL} target="_blank" rel="noopener noreferrer">
          {t("steamimp.connect.openSteam")} <ExternalLink className="size-4" aria-hidden />
        </a>
      </Button>
      <CodesSchematic />
      <div className="grid gap-4 lg:grid-cols-2">
        <label className="space-y-1.5">
          <span className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground">
              {t("steamimp.connect.knownLabel")}
            </span>
            <FieldStatus state={knownState} />
          </span>
          <Input
            value={knownCode}
            onChange={(e) => setKnownCode(e.target.value)}
            placeholder="CSGO-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
            aria-invalid={knownState === "invalid"}
            name="steam-match-token"
          />
          <span className="block text-xs text-muted-foreground">
            {t("steamimp.connect.knownHelp")}
          </span>
        </label>
        <label className="space-y-1.5">
          <span className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground">
              {t("steamimp.connect.authLabel")}
            </span>
            <FieldStatus state={authState} />
          </span>
          <PasswordInput
            value={authCode}
            onChange={(e) => setAuthCode(e.target.value)}
            placeholder="XXXX-XXXXX-XXXX"
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
            aria-invalid={authState === "invalid"}
            name="steam-history-auth"
          />
          <span className="block text-xs text-muted-foreground">
            {t("steamimp.connect.authHelp")}
          </span>
        </label>
      </div>
      <p className="flex items-start gap-2 rounded-lg border border-border bg-background/40 p-3 text-xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        {t("steamimp.connect.security")}
      </p>
      {error ? (
        <p className="text-sm text-destructive" role="alert" data-connect-error={error}>
          {t(`steamimp.error.${error}` as TranslationKey)}
        </p>
      ) : null}
      <Button
        type="submit"
        disabled={knownState !== "valid" || authState !== "valid" || connect.isPending}
      >
        {connect.isPending ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <PlugZap className="size-4" aria-hidden />
        )}
        {connect.isPending
          ? t("steamimp.connect.checking")
          : reconnect
            ? t("steamimp.connect.reconnect")
            : t("steamimp.connect.submit")}
      </Button>
    </form>
  );
}

/* ----------------------------------------------------------------- acquisition hook */

interface LiveProgress {
  phase: "download" | "decompress" | "upload";
  percent: number | null;
}

function useAcquisition(onChanged: () => void, companion: Companion | null | undefined) {
  const [running, setRunning] = useState(false);
  const [live, setLive] = useState<Record<string, LiveProgress>>({});
  const [last, setLast] = useState<
    | null
    | { ok: false; code: string }
    | { ok: true; found: number; attempted: number; submitted: number; failed: number }
  >(null);
  const busy = useRef(false);

  const run = useCallback(async () => {
    if (!companion || busy.current) return;
    busy.current = true;
    setRunning(true);
    setLive({});
    const onEvent = (e: AcquireEvent) => {
      if (e.kind === "download")
        setLive((s) => ({
          ...s,
          [e.valveMatchId]: {
            phase: "download",
            percent: e.total ? Math.round((e.received / e.total) * 100) : null,
          },
        }));
      else if (e.kind === "decompress")
        setLive((s) => ({
          ...s,
          [e.valveMatchId]: { phase: "decompress", percent: Math.round(e.fraction * 100) },
        }));
      else if (e.kind === "upload")
        setLive((s) => ({ ...s, [e.valveMatchId]: { phase: "upload", percent: e.percent } }));
      else if (e.kind === "submitted" || e.kind === "failed") {
        setLive((s) => {
          const next = { ...s };
          delete next[e.valveMatchId];
          return next;
        });
        onChanged();
      }
    };
    try {
      const summary = await acquireSteamDemos({
        companion,
        report: (data) => reportSteamGcpdMatches({ data }),
        decompress: decompressReplay,
        submit: async (file, onProgress) => {
          const r = await submitDemo(file, {
            onProgress: (p) => {
              if (p.state === "uploading") onProgress(p.percent);
            },
          });
          return { jobId: r.jobId };
        },
        link: (data) => linkSteamDemoUpload({ data }),
        fail: (data) => markSteamAcquisitionFailed({ data }),
        onEvent,
      });
      setLast(summary);
      try {
        window.localStorage.setItem(AUTO_ACQUIRE_KEY, String(Date.now()));
      } catch {
        /* storage unavailable: auto-run simply happens again next visit */
      }
    } finally {
      busy.current = false;
      setRunning(false);
      setLive({});
      onChanged();
    }
  }, [companion, onChanged]);

  return { companion, running, live, last, run };
}

/** Master-admin only: which Steam server settings the runtime sees (booleans, never values). */
function SteamServerDiagnostics() {
  const t = useT();
  const diag = useQuery({
    queryKey: ["steam-import", "diagnostics"],
    queryFn: () => getSteamDiagnostics(),
    staleTime: 30_000,
  });
  const d = diag.data;
  if (!d) return null;
  const items: Array<[string, boolean]> = [
    ["STEAM_INTEGRATION_ENABLED", d.enabled],
    ["STEAM_OPENID_REALM (https)", d.realm && d.transportSecure],
    ["STEAM_OPENID_RETURN_URL (in realm)", d.returnUrl && d.returnUrlInsideRealm],
    ["STEAM_OPENID_ENDPOINT", d.endpoint],
    ["STEAM_WEB_API_KEY", d.webApiKey],
    ["OpenID ready", d.openidReady],
    ["Web API ready", d.webApiReady],
  ];
  return (
    <div className="mt-2 space-y-1" data-steam-diagnostics={d.openidReady ? "ready" : "not_ready"}>
      <p className="font-medium">{t("steamimp.diagnostics.title")}</p>
      <ul className="grid gap-x-4 gap-y-0.5 font-mono sm:grid-cols-2">
        {items.map(([name, ok]) => (
          <li key={name} data-diag={name} data-ok={ok ? "1" : "0"}>
            {ok ? "✓" : "✗"} {name}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ----------------------------------------------------------------- page */

export function SteamAutoImport() {
  const t = useT();
  const fmt = useDateTime();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);

  const status = useQuery<SteamImportStatus>({
    queryKey: ["steam-import", "status"],
    queryFn: () => getSteamAutoImportStatus(),
  });
  const matches = useQuery<SteamMatchView[]>({
    queryKey: ["steam-import", "matches"],
    queryFn: () => listSteamDiscoveredMatches(),
    enabled: Boolean(status.data?.enabled),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((m) => m.state === "queued" || m.state === "processing")
        ? 5000
        : false,
  });

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["steam-import"] });
  }, [queryClient]);
  const env = useImportEnvironment();
  const acq = useAcquisition(refresh, env.companion);

  const sync = useMutation({
    mutationFn: () => syncSteamMatchHistoryNow(),
    onSuccess: (r) => {
      if (!r.ok) setNotice(`error.${r.reason}`);
      else if (r.newMatches === 0) setNotice("sync.none");
      else setNotice("sync.found");
      refresh();
    },
    onError: () => setNotice("error.STEAM_UNAVAILABLE"),
  });
  const auto = useMutation({
    mutationFn: (enabled: boolean) => setSteamAutoSync({ data: { enabled } }),
    onSuccess: refresh,
  });
  const revoke = useMutation({
    mutationFn: () => revokeSteamMatchHistory(),
    onSuccess: () => {
      setNotice("revoked");
      refresh();
    },
  });

  const s = status.data;
  const auth = s?.authorization ?? null;
  const connected = auth?.status === "active" || auth?.status === "paused";
  const lastSync = useMemo(
    () => (sync.data && sync.data.ok ? sync.data.newMatches : null),
    [sync.data],
  );

  // Automatic acquisition on visit (at most every 15 min), only when everything is in place.
  const autoTried = useRef(false);
  useEffect(() => {
    // Method 2 stands alone: the extension needs the verified Steam identity, not the codes.
    if (autoTried.current || !acq.companion || !s?.steamVerified || !matches.isSuccess) return;
    autoTried.current = true;
    let lastRun = 0;
    try {
      lastRun = Number(window.localStorage.getItem(AUTO_ACQUIRE_KEY) ?? 0);
    } catch {
      lastRun = 0;
    }
    if (Date.now() - lastRun > AUTO_ACQUIRE_EVERY_MS) void acq.run();
  }, [acq, s?.steamVerified, matches.isSuccess]);

  if (status.isLoading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> {t("steamimp.loading")}
      </p>
    );
  }
  if (!s || !s.enabled) {
    return (
      <Panel data-steam-import="disabled">
        <p className="text-sm text-muted-foreground">{t("steamimp.disabled")}</p>
      </Panel>
    );
  }

  const step1Done = s.steamVerified;
  const codesState: SteamCodesState = steamCodesState(auth?.status ?? null);
  const extState: SteamExtensionState = steamExtensionState({
    blocked: extensionBlocked(env),
    companion: acq.companion,
    running: acq.running,
    last: acq.last,
  });
  const counts = s.counts;
  const list = matches.data ?? [];

  return (
    <div className="space-y-6" data-steam-import="enabled">
      {s.adminPreview ? (
        <p
          className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning"
          data-steam-admin-preview
        >
          {t("steamimp.adminPreview")}
        </p>
      ) : null}
      {s.adminPreview || !s.configReady ? (
        <div className="rounded-lg border border-border bg-background/40 px-3 py-2 text-xs text-muted-foreground">
          <SteamServerDiagnostics />
        </div>
      ) : null}
      {!s.configReady ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {t("steamimp.notConfigured")}
          {s.config ? (
            <span className="mt-1 block font-mono" data-steam-config>
              {fill(t("steamimp.configDetail"), {
                api: s.config.webApiKey ? "ok" : "missing",
                key: s.config.encryptionKey,
                storage: s.config.storage ? "ok" : "missing",
              })}
            </span>
          ) : null}
        </p>
      ) : null}

      {/* -------- STEAM — two independent methods over the same verified identity */}
      <Panel className="space-y-6" data-steam-connection>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-lg border border-[#66c0f4]/35 bg-[#66c0f4]/10 text-[#66c0f4]">
            <SteamIcon className="size-6" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-foreground">
              {t("steamdual.title")}
            </h2>
            <p className="text-sm text-muted-foreground">{t("steamdual.subtitle")}</p>
          </div>
        </div>

        <div className="space-y-3 border-t border-border pt-5" data-step="1">
          <StepHeader
            n={1}
            title={t("steamimp.step1.title")}
            done={step1Done}
            current={!step1Done}
          />
          {step1Done ? (
            <p className="pl-11 text-sm text-muted-foreground">
              {fill(t("steamimp.step1.done"), { suffix: s.steamIdSuffix ?? DASH })}
            </p>
          ) : (
            <div className="space-y-2 pl-11">
              <p className="text-sm text-muted-foreground">{t("steamimp.step1.todo")}</p>
              <Button asChild size="sm" variant="outline">
                <Link to="/connected-accounts">{t("steamimp.step1.cta")}</Link>
              </Button>
            </div>
          )}
        </div>

        <p className="border-t border-border pt-5 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
          {t("steamdual.choose")}
        </p>
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Method 1 — Steam codes (server-side discovery) */}
          <section
            className="min-w-0 space-y-4 rounded-xl border border-border bg-background/40 p-4"
            data-steam-method="codes"
            data-method-state={codesState}
          >
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs uppercase tracking-[0.18em] text-primary">
                  {t("steamdual.m1.eyebrow")}
                </p>
                <h3 className="font-display text-base font-semibold text-foreground">
                  {t("steamdual.m1.title")}
                </h3>
                <p className="text-sm text-muted-foreground">{t("steamdual.m1.text")}</p>
              </div>
              <ToneBadge
                tone={connected ? "brand" : codesState === "needs_auth" ? "attention" : "neutral"}
                className="font-mono uppercase tracking-wider"
                data-steam-connection-state={auth?.status ?? "none"}
              >
                {t(`steamdual.state.${codesState}` as TranslationKey)}
              </ToneBadge>
            </div>
            {!step1Done ? (
              <p className="text-sm text-muted-foreground">{t("steamimp.step2.locked")}</p>
            ) : connected ? (
              <div className="space-y-4" data-steam-authorized>
                <dl className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <dt className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
                      {t("steamimp.auth.code")}
                    </dt>
                    <dd className="font-mono text-foreground">{auth?.codeHint ?? DASH}</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
                      {t("steamimp.auth.lastAttempt")}
                    </dt>
                    <dd className="text-foreground">{fmt(auth?.lastAttemptAt ?? null)}</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
                      {t("steamimp.auth.lastSuccess")}
                    </dt>
                    <dd className="text-foreground">{fmt(auth?.lastSuccessAt ?? null)}</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
                      {t("steamimp.auth.nextSync")}
                    </dt>
                    <dd className="text-foreground">
                      {auth?.autoSync ? fmt(auth?.nextSyncAt ?? null) : t("steamimp.auth.autoOff")}
                    </dd>
                  </div>
                </dl>
                <div className="flex flex-wrap items-center gap-3">
                  <Button size="sm" onClick={() => sync.mutate()} disabled={sync.isPending}>
                    <RefreshCw
                      className={cn("size-4", sync.isPending && "animate-spin")}
                      aria-hidden
                    />
                    {t("steamimp.auth.syncNow")}
                  </Button>
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Switch
                      checked={auth?.autoSync ?? false}
                      onCheckedChange={(v) => auto.mutate(v)}
                      disabled={auto.isPending}
                      aria-label={t("steamimp.auth.auto")}
                    />
                    {t("steamimp.auth.auto")}
                  </label>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto text-muted-foreground"
                    onClick={() => revoke.mutate()}
                    disabled={revoke.isPending}
                  >
                    <Unplug className="size-4" aria-hidden /> {t("steamimp.auth.revoke")}
                  </Button>
                </div>
                {auth?.lastStopReason ? (
                  <p className="text-xs text-muted-foreground" data-last-stop={auth.lastStopReason}>
                    {fill(t("steamimp.auth.lastResult"), {
                      result: t(`steamimp.stop.${auth.lastStopReason}` as TranslationKey),
                      count: String(lastSync ?? auth.lastNewMatches ?? 0),
                    })}
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3">
                {auth && auth.status !== "revoked" ? (
                  <p
                    className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning"
                    data-steam-reauth={auth.status}
                  >
                    {t(`steamimp.reauth.${auth.status}` as TranslationKey)}
                  </p>
                ) : null}
                <ConnectForm onDone={refresh} reconnect={Boolean(auth)} />
              </div>
            )}
          </section>

          {/* Method 2 — CS2 INSIGHTS Match Importer (the player's browser, no codes) */}
          <section
            className="min-w-0 space-y-4 rounded-xl border border-border bg-background/40 p-4"
            data-steam-method="extension"
            data-method-state={extState}
          >
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs uppercase tracking-[0.18em] text-context">
                  {t("steamdual.m2.eyebrow")}
                </p>
                <h3 className="font-display text-base font-semibold text-foreground">
                  {t("steamdual.m2.title")}
                </h3>
                <p className="text-sm text-muted-foreground">{t("steamdual.m2.text")}</p>
              </div>
              <ToneBadge
                tone={
                  extState === "done" || extState === "installed"
                    ? "brand"
                    : extState === "session_unavailable" || extState === "error"
                      ? "attention"
                      : "neutral"
                }
                className="font-mono uppercase tracking-wider"
              >
                {t(`steamdual.state.${extState}` as TranslationKey)}
              </ToneBadge>
            </div>
            <ImporterEnvironmentHint env={env} />
            {extensionBlocked(env) ? null : !step1Done ? (
              <p className="text-sm text-muted-foreground">{t("steamimp.step2.locked")}</p>
            ) : (
              <div className="space-y-3">
                {acq.companion === undefined ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-hidden />{" "}
                    {t("steamimp.step3.detecting")}
                  </p>
                ) : acq.companion ? (
                  <>
                    <p className="text-sm text-muted-foreground" data-companion="detected">
                      {fill(t("steamimp.step3.detected"), { version: acq.companion.version })}
                    </p>
                    <Button
                      size="sm"
                      onClick={() => void acq.run()}
                      disabled={acq.running}
                      data-acquire-now
                    >
                      {acq.running ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                      ) : (
                        <Download className="size-4" aria-hidden />
                      )}
                      {acq.running ? t("steamimp.step3.running") : t("steamimp.step3.run")}
                    </Button>
                    {acq.last ? (
                      <p className="text-xs text-muted-foreground" data-acquire-result>
                        {acq.last.ok
                          ? fill(t("steamimp.step3.result"), {
                              found: String(acq.last.found),
                              submitted: String(acq.last.submitted),
                              failed: String(acq.last.failed),
                            })
                          : fill(
                              t(
                                `steamimp.acqError.${acqErrorKey(acq.last.code)}` as TranslationKey,
                              ),
                              {
                                code: acq.last.code,
                              },
                            )}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <div className="space-y-2" data-companion="missing">
                    <p className="text-sm text-muted-foreground">{t("steamimp.step3.missing")}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm">
                        <a
                          href={MATCH_IMPORTER_STORE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-steam-install-extension
                        >
                          <ExternalLink className="size-4" aria-hidden />
                          {t("importer.store.cta")}
                        </a>
                      </Button>
                      <Button asChild size="sm" variant="outline">
                        <Link to="/connected-accounts">{t("steamdual.m2.howto")}</Link>
                      </Button>
                      <Button size="sm" variant="ghost" onClick={env.recheck}>
                        <RefreshCw className="size-4" aria-hidden /> {t("env.recheck")}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">{t("steamimp.step3.assisted")}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm" variant="outline">
                        <a href={GCPD_URL} target="_blank" rel="noopener noreferrer">
                          {t("steamimp.step3.openGcpd")}{" "}
                          <ExternalLink className="size-4" aria-hidden />
                        </a>
                      </Button>
                      <Button asChild size="sm" variant="outline">
                        <Link to="/upload">{t("steamimp.step3.upload")}</Link>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
        <p className="text-xs text-muted-foreground" data-steam-dual-note>
          {t("steamdual.together")}
        </p>
      </Panel>

      {notice ? (
        <p className="text-sm text-muted-foreground" role="status" data-steam-notice={notice}>
          {t(`steamimp.${notice}` as TranslationKey)}
        </p>
      ) : null}

      {/* -------- sync state */}
      <Panel data-steam-counts>
        <h2 className="mb-4 font-display text-base font-semibold text-foreground">
          {t("steamimp.counts.title")}
        </h2>
        <ul className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {(
            [
              ["found", counts.found + counts.demo_available + counts.no_demo],
              ["no_demo", counts.no_demo],
              ["demo_available", counts.demo_available],
              ["in_pipeline", counts.queued + counts.processing],
              ["processed", counts.processed],
              ["errors", counts.acquisition_failed + counts.processing_failed],
            ] as const
          ).map(([key, value]) => (
            <li key={key} className="rounded-lg border border-border bg-background/40 p-3">
              <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
                {t(`steamimp.counts.${key}` as TranslationKey)}
              </p>
              <p className="font-display text-2xl font-semibold text-foreground" data-count={key}>
                {value}
              </p>
            </li>
          ))}
        </ul>
      </Panel>

      {/* -------- discovered matches */}
      <Panel data-steam-matches>
        <h2 className="mb-4 font-display text-base font-semibold text-foreground">
          {t("steamimp.list.title")}
        </h2>
        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("steamimp.list.empty")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {list.map((m) => {
              const progress = acq.live[m.valveMatchId];
              return (
                <li
                  key={m.valveMatchId}
                  className="flex flex-wrap items-center gap-3 py-3"
                  data-steam-match={m.state}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-sm font-semibold text-foreground">
                      {m.mapName ?? t("steamimp.list.mapUnknown")}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {m.matchStartedAt
                        ? fmt(m.matchStartedAt)
                        : fill(t("steamimp.list.discovered"), { date: fmt(m.discoveredAt) })}
                      {m.shareCodeMasked ? ` · ${m.shareCodeMasked}` : ""}
                      {m.result ? ` · ${m.result}` : ""}
                    </p>
                  </div>
                  {progress ? (
                    <ToneBadge tone="attention" className="font-mono uppercase tracking-wider">
                      {t(`steamimp.live.${progress.phase}` as TranslationKey)}
                      {progress.percent !== null ? ` ${progress.percent}%` : ""}
                    </ToneBadge>
                  ) : (
                    <ToneBadge
                      tone={STATE_TONE[m.state]}
                      className="font-mono uppercase tracking-wider"
                    >
                      {t(`steamimp.state.${m.state}` as TranslationKey)}
                    </ToneBadge>
                  )}
                  {m.state === "processed" && m.matchId ? (
                    <Button asChild size="sm" variant="outline">
                      <Link to="/matches/$matchId" params={{ matchId: m.matchId }}>
                        {t("steamimp.list.matchRoom")}
                      </Link>
                    </Button>
                  ) : m.state === "acquisition_failed" && acq.companion ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void acq.run()}
                      disabled={acq.running}
                    >
                      {t("steamimp.list.retry")}
                    </Button>
                  ) : null}
                  {m.acquisitionError && m.state === "acquisition_failed" ? (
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
        )}
      </Panel>
    </div>
  );
}

/** Small entry point (Steam tile / Steam card): visible only when the feature is usable. */
export function SteamAutoImportEntry({ className }: { className?: string }) {
  const t = useT();
  const status = useQuery<SteamImportStatus>({
    queryKey: ["steam-import", "status"],
    queryFn: () => getSteamAutoImportStatus(),
    staleTime: 60_000,
  });
  if (!status.data?.enabled) return null;
  return (
    <Button asChild size="sm" variant="outline" className={className}>
      <Link to="/steam-import" data-steam-import-entry>
        {t("steamimp.entry")}
      </Link>
    </Button>
  );
}
