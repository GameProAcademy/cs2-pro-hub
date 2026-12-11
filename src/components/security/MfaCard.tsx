/**
 * Two-step verification card (Advanced Defense §1.1 / §1.2).
 *
 * OPTIONAL for every account, administrators included. The toggle shows ONLY the state confirmed
 * by the server (`getSecondFactorState`): flipping it never claims "on" by itself. Turning it on
 * e-mails a code to the account's own address and is complete only when that code is verified by
 * the server; turning it off needs a fresh code too, from an already verified session. An account
 * that still has a legacy authenticator-app factor can remove it here with a current app code.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useState } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { SafeForm } from "@/components/common/SafeForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  listTotpFactors,
  normalizeTotp,
  secondFactorErrorKey,
  verifyTotp,
} from "@/lib/security/mfa";
import {
  getSecondFactorState,
  sendSecondFactorCode,
  verifySecondFactorCode,
  type SecondFactorFailure,
} from "@/lib/security/secondFactor.functions";

type Flow = { kind: "idle" } | { kind: "enable" | "disable"; email: string } | { kind: "legacy" };

export function MfaCard({ className }: { className?: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: ["security", "second-factor"],
    queryFn: () => getSecondFactorState(),
  });
  const legacy = useQuery({ queryKey: ["security", "mfa-factors"], queryFn: listTotpFactors });
  const legacyFactors = (legacy.data ?? []).filter((f) => f.status === "verified");
  const [flow, setFlow] = useState<Flow>({ kind: "idle" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const enabled = state.data?.enabled === true;

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["security"] });
  }

  function fail(reason: SecondFactorFailure | null) {
    setError(t(reason ? secondFactorErrorKey(reason) : "mfa.errorGeneric"));
  }

  async function start(kind: "enable" | "disable") {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const r = await sendSecondFactorCode({ data: { purpose: kind } }).catch(() => null);
    setBusy(false);
    if (!r) return fail(null);
    if (!r.ok) {
      if (r.reason === "state") await refresh();
      return fail(r.reason);
    }
    setCode("");
    setFlow({ kind, email: r.email });
  }

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (busy || flow.kind === "idle") return;
    setError(null);
    const value = normalizeTotp(code);
    if (!value) return fail("invalid");
    setBusy(true);
    try {
      if (flow.kind === "legacy") {
        let proven = false;
        for (const f of legacyFactors) {
          if (await verifyTotp(f.id, value)) {
            const { error: e } = await supabase.auth.mfa.unenroll({ factorId: f.id });
            proven = !e;
            break;
          }
        }
        if (!proven) return fail("invalid");
        setFlow({ kind: "idle" });
        setNotice(t("mfa.disabledOk"));
        await refresh();
        return;
      }
      const r = await verifySecondFactorCode({ data: { purpose: flow.kind, code: value } }).catch(
        () => null,
      );
      if (!r) return fail(null);
      if (!r.ok) {
        setCode("");
        return fail(r.reason);
      }
      setNotice(flow.kind === "enable" ? t("mfa.enabledOk") : t("mfa.disabledOk"));
      setFlow({ kind: "idle" });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const pendingKind = flow.kind === "enable" || flow.kind === "disable" ? flow.kind : null;

  return (
    <ChartCard title={t("mfa.title")} showDemoTag={false} className={cn("h-full", className)}>
      <p className="text-xs leading-relaxed text-muted-foreground">{t("mfa.subtitle")}</p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{t("mfa.optional")}</p>

      <div className="mt-4 flex items-center justify-between gap-3 rounded-md border border-border px-3 py-3">
        <Label htmlFor="mfa-toggle" className="text-sm font-medium">
          {t("mfa.toggleLabel")}
          <span
            className="mt-0.5 block text-xs font-normal text-muted-foreground"
            data-testid="mfa-status"
          >
            {state.isPending ? "…" : enabled ? t("mfa.statusOn") : t("mfa.statusOff")}
          </span>
        </Label>
        <div className="flex items-center gap-2">
          {busy || state.isFetching ? (
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
          ) : null}
          <Switch
            id="mfa-toggle"
            data-testid="mfa-toggle"
            // The server's confirmed state, never an optimistic one.
            checked={enabled}
            disabled={state.isPending || state.isError || busy || flow.kind !== "idle"}
            onCheckedChange={(next) => void start(next ? "enable" : "disable")}
            aria-busy={busy}
          />
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{t("mfa.strengthNote")}</p>

      {pendingKind ? (
        <SafeForm className="mt-4 space-y-3" onSubmit={confirm} noValidate>
          <p className="text-sm">
            {t(pendingKind === "enable" ? "mfa.enableIntro" : "mfa.disableIntro").replace(
              "{email}",
              flow.kind === "enable" || flow.kind === "disable" ? flow.email : "",
            )}
          </p>
          <div className="space-y-2">
            <Label htmlFor="mfa-card-code">{t("mfa.codeLabel")}</Label>
            <Input
              id="mfa-card-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={busy}
              autoFocus
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant={pendingKind === "disable" ? "destructive" : "default"}
              disabled={busy}
            >
              {pendingKind === "enable" ? t("mfa.confirmEnable") : t("mfa.confirmDisable")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void start(pendingKind)}
            >
              {t("mfa.resend")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setFlow({ kind: "idle" });
                setError(null);
              }}
            >
              {t("mfa.cancel")}
            </Button>
          </div>
        </SafeForm>
      ) : null}

      {legacyFactors.length > 0 && flow.kind === "idle" ? (
        <div className="mt-4 space-y-2 rounded-md border border-warning/40 p-3 text-xs">
          <p>{t("mfa.legacyRemoveHint")}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setCode("");
              setError(null);
              setFlow({ kind: "legacy" });
            }}
          >
            {t("mfa.legacyRemove")}
          </Button>
        </div>
      ) : null}
      {flow.kind === "legacy" ? (
        <SafeForm className="mt-4 space-y-3" onSubmit={confirm} noValidate>
          <Label htmlFor="mfa-legacy-code">{t("mfa.legacyCodeLabel")}</Label>
          <Input
            id="mfa-legacy-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={busy}
          />
          <div className="flex gap-2">
            <Button type="submit" variant="destructive" disabled={busy}>
              {t("mfa.legacyRemove")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setFlow({ kind: "idle" })}>
              {t("mfa.cancel")}
            </Button>
          </div>
        </SafeForm>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-3 text-sm text-primary">
          {notice}
        </p>
      ) : null}
    </ChartCard>
  );
}
