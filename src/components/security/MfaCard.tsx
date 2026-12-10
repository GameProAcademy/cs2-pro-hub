/**
 * Security Program Phase 2 — OPTIONAL two-step verification (TOTP authenticator app).
 *
 * Voluntary for every account, administrators included: without it nothing changes and nothing is
 * blocked. Once enabled, signing in asks for the 6-digit code and the database serves an account
 * only from a verified (AAL2) session. Turning it off asks for a current code first (fresh proof
 * of possession), on top of the auth server's own rule that only an AAL2 session may remove a
 * verified factor. Each person manages only their own factors: there is no API to change anyone
 * else's.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, ShieldCheck, ShieldOff } from "lucide-react";
import { useState } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { SafeForm } from "@/components/common/SafeForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { notifySecurityChange } from "@/lib/security/securityAlerts.functions";
import { listTotpFactors, normalizeTotp, verifyTotp, type TotpFactor } from "@/lib/security/mfa";

/** Main device + one backup device. */
export const MAX_TOTP_FACTORS = 2;

type Mode =
  | { kind: "idle" }
  | { kind: "enroll"; factorId: string; qr: string; secret: string }
  | { kind: "disable"; factorId: string };

export function MfaCard() {
  const t = useT();
  const queryClient = useQueryClient();
  const factors = useQuery({ queryKey: ["security", "mfa-factors"], queryFn: listTotpFactors });
  const [mode, setMode] = useState<Mode>({ kind: "idle" });
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const verified = (factors.data ?? []).filter((f) => f.status === "verified");
  const enabled = verified.length > 0;

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["security", "mfa-factors"] });
  }

  function back() {
    setMode({ kind: "idle" });
    setCode("");
    setError(null);
  }

  async function startEnroll() {
    if (loading) return;
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      // An abandoned enrolment leaves an UNVERIFIED factor (it never locks the account). Clear it
      // so the new one can be created; removing an unverified factor needs no second factor.
      for (const f of (factors.data ?? []).filter((x) => x.status === "unverified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `GamePro ${new Date().toISOString().slice(0, 16)}`,
      });
      if (enrollError || !data) {
        setError(t("mfa.errorGeneric"));
        return;
      }
      setCode("");
      setMode({
        kind: "enroll",
        factorId: data.id,
        qr: data.totp.qr_code,
        secret: data.totp.secret,
      });
    } catch {
      setError(t("mfa.errorGeneric"));
    } finally {
      setLoading(false);
    }
  }

  async function confirmEnroll(event: React.FormEvent) {
    event.preventDefault();
    if (loading || mode.kind !== "enroll") return;
    setError(null);
    const totp = normalizeTotp(code);
    if (!totp) return setError(t("mfa.errorCode"));
    setLoading(true);
    const ok = await verifyTotp(mode.factorId, totp);
    setLoading(false);
    if (!ok) {
      setCode("");
      return setError(t("mfa.errorCode"));
    }
    back();
    setNotice(t("mfa.enabledOk"));
    void notifySecurityChange({ data: { event: "mfa_enabled" } }).catch(() => null);
    await refresh();
  }

  async function cancelEnroll() {
    if (mode.kind === "enroll") {
      try {
        await supabase.auth.mfa.unenroll({ factorId: mode.factorId });
      } catch {
        /* the unverified factor is harmless; it is cleared on the next attempt */
      }
    }
    back();
    await refresh();
  }

  async function confirmDisable(event: React.FormEvent) {
    event.preventDefault();
    if (loading || mode.kind !== "disable") return;
    setError(null);
    const totp = normalizeTotp(code);
    if (!totp) return setError(t("mfa.errorCode"));
    setLoading(true);
    try {
      // Fresh proof: a current code from ANY of the account's authenticators.
      let proven = false;
      for (const f of verified) {
        if (await verifyTotp(f.id, totp)) {
          proven = true;
          break;
        }
      }
      if (!proven) {
        setCode("");
        setError(t("mfa.errorCode"));
        return;
      }
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({
        factorId: mode.factorId,
      });
      if (unenrollError) {
        setError(t("mfa.errorGeneric"));
        return;
      }
      back();
      setNotice(t("mfa.disabledOk"));
      void notifySecurityChange({ data: { event: "mfa_disabled" } }).catch(() => null);
      await refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <ChartCard title={t("mfa.title")} showDemoTag={false}>
      <p className="text-xs leading-relaxed text-muted-foreground">{t("mfa.subtitle")}</p>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{t("mfa.optional")}</p>

      {factors.isPending ? (
        <Loader2 className="mt-4 size-5 animate-spin text-primary" aria-hidden />
      ) : (
        <div className="mt-4 flex items-center gap-2 text-sm" data-testid="mfa-status">
          {enabled ? (
            <ShieldCheck className="size-4 text-primary" aria-hidden />
          ) : (
            <ShieldOff className="size-4 text-muted-foreground" aria-hidden />
          )}
          <span>{enabled ? t("mfa.statusOn") : t("mfa.statusOff")}</span>
        </div>
      )}

      {mode.kind === "idle" && !factors.isPending ? (
        <div className="mt-4 space-y-3">
          {verified.map((f: TotpFactor, i) => (
            <div
              key={f.id}
              className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm"
            >
              <span>
                {i === 0 ? t("mfa.mainDevice") : t("mfa.backupDevice")}
                <span className="ml-2 text-xs text-muted-foreground">
                  {new Date(f.createdAt).toLocaleDateString()}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setNotice(null);
                  setCode("");
                  setMode({ kind: "disable", factorId: f.id });
                }}
              >
                {t("mfa.remove")}
              </Button>
            </div>
          ))}
          {verified.length < MAX_TOTP_FACTORS ? (
            <Button type="button" onClick={startEnroll} disabled={loading}>
              {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              {enabled ? t("mfa.addBackup") : t("mfa.enable")}
            </Button>
          ) : null}
          {enabled ? (
            <p className="text-xs leading-relaxed text-muted-foreground">{t("mfa.backupHint")}</p>
          ) : null}
        </div>
      ) : null}

      {mode.kind === "enroll" ? (
        <SafeForm className="mt-4 space-y-4" onSubmit={confirmEnroll} noValidate>
          <p className="text-sm">{t("mfa.scanQr")}</p>
          <img
            src={mode.qr}
            alt={t("mfa.qrAlt")}
            className="size-44 rounded-md bg-white p-2"
            width={176}
            height={176}
          />
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">{t("mfa.secretLabel")}</p>
            <code className="block break-all rounded bg-muted px-2 py-1 text-xs">
              {mode.secret}
            </code>
          </div>
          <div className="space-y-2">
            <Label htmlFor="mfa-enroll-code">{t("mfa.codeLabel")}</Label>
            <Input
              id="mfa-enroll-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={loading}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={loading}>
              {t("mfa.confirmEnable")}
            </Button>
            <Button type="button" variant="ghost" onClick={cancelEnroll} disabled={loading}>
              {t("mfa.cancel")}
            </Button>
          </div>
        </SafeForm>
      ) : null}

      {mode.kind === "disable" ? (
        <SafeForm className="mt-4 space-y-4" onSubmit={confirmDisable} noValidate>
          <p className="text-sm">{t("mfa.disableConfirm")}</p>
          <div className="space-y-2">
            <Label htmlFor="mfa-disable-code">{t("mfa.codeLabel")}</Label>
            <Input
              id="mfa-disable-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={loading}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="destructive" disabled={loading}>
              {t("mfa.remove")}
            </Button>
            <Button type="button" variant="ghost" onClick={back} disabled={loading}>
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
