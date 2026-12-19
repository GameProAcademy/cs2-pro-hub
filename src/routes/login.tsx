import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import gameproSymbol from "@/assets/gamepro-symbol.png";
import { FaceitIcon } from "@/components/brand/BrandIcons";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { useTurnstile } from "@/components/security/Turnstile";
import { useT, type TranslationKey } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { authErrorKey, fetchAccountStatus, isCaptchaError, isValidEmail } from "@/lib/auth";
import { SafeForm } from "@/components/common/SafeForm";
import { FACEIT_LOGIN_REASONS, type FaceitLoginReason } from "@/lib/faceit/faceitLogin";
import { getAdminSessionProbe } from "@/lib/admin.functions";
import { markSignIn } from "@/lib/startPanel";
import { postLoginTarget, safeReturnTo } from "@/lib/postLogin";
import { mfaStep } from "@/lib/security/mfa";
import { finishSignIn } from "@/lib/security/postSignIn";
import { silentAttemptAllowed } from "@/lib/gameproId/config";
import { startGameProIdSignIn } from "@/lib/gameproId/signIn";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Entrar — CS2 PRO INSIGHTS" },
      {
        name: "description",
        content:
          "Acesse o CS2 PRO INSIGHTS e acompanhe sua análise de performance em Counter-Strike 2.",
      },
      { property: "og:title", content: "Entrar — CS2 PRO INSIGHTS" },
      {
        property: "og:description",
        content: "Plataforma de análise de performance e treinamento personalizado para CS2.",
      },
    ],
  }),
  // PM5: result of a "Continue with FACEIT" attempt (a fixed reason code, never a token).
  // VGLX: `returnTo` — the in-app page the visitor was sent away from (validated, never an
  // auth page or another origin).
  validateSearch: (
    search: Record<string, unknown>,
  ): { faceit?: FaceitLoginReason; returnTo?: string; gameproId?: "failed" } => {
    const raw = search["faceit"];
    const returnTo = safeReturnTo(search["returnTo"]);
    return {
      ...(search["gameproId"] === "failed" ? { gameproId: "failed" as const } : {}),
      ...(typeof raw === "string" && (FACEIT_LOGIN_REASONS as readonly string[]).includes(raw)
        ? { faceit: raw as FaceitLoginReason }
        : {}),
      ...(returnTo ? { returnTo } : {}),
    };
  },
  component: LoginPage,
});

function LoginPage() {
  const t = useT();
  const navigate = useNavigate();
  const { faceit, returnTo, gameproId } = Route.useSearch();
  const [mode, setMode] = useState<"signIn" | "forgot">("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Security Program Phase 3 — Turnstile; verified by the auth server (Lovable Cloud CAPTCHA).
  const loginCaptcha = useTurnstile("login");
  // PX 2.0: one submit at a time, even on a fast double click (state updates are async).
  const inFlight = useRef(false);
  const resetCaptcha = useTurnstile("password_reset");
  // Mission 2 — automatic sign-in: a session already persisted by Supabase Auth (persistSession +
  // autoRefreshToken) goes straight to the app. getUser() checks it with the Auth server, so a
  // revoked or expired session is NOT reused: it is cleared locally and the form is shown.
  const [resuming, setResuming] = useState(true);
  useEffect(() => {
    let cancelled = false;
    let redirecting = false;
    void (async () => {
      try {
        const { data: local } = await supabase.auth.getSession();
        // GamePro ID single sign-on: with no local session, ask id.gamepro.gg once per tab session
        // without showing anything (prompt=none). Signed in there → signed in here; otherwise the
        // callback comes straight back to this form.
        if (
          !local.session &&
          !faceit &&
          !gameproId &&
          silentAttemptAllowed(window.sessionStorage)
        ) {
          if (await startGameProIdSignIn({ returnTo, silent: true })) {
            redirecting = true;
            return;
          }
        }
        if (!local.session || faceit) return;
        const { data, error: userError } = await supabase.auth.getUser();
        if (userError || !data.user) {
          await supabase.auth.signOut({ scope: "local" });
          return;
        }
        // Optional MFA: a resumed session that has not verified the code goes to /mfa.
        if ((await mfaStep()) === "verify") {
          if (!cancelled)
            navigate({ to: "/mfa", search: returnTo ? { returnTo } : {}, replace: true });
          return;
        }
        if ((await fetchAccountStatus(data.user.id)) !== "active") return;
        let isAdmin = false;
        if (!safeReturnTo(returnTo)) {
          try {
            isAdmin = !!(await getAdminSessionProbe())?.isMaster;
          } catch {
            isAdmin = false;
          }
        }
        if (!cancelled) {
          navigate({ to: postLoginTarget({ returnTo, isAdmin }), replace: true });
          return;
        }
      } catch {
        // No usable session: the form is shown.
      } finally {
        if (!cancelled && !redirecting) setResuming(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSignIn(event: React.FormEvent) {
    event.preventDefault();
    if (loading || inFlight.current) return;
    inFlight.current = true;
    try {
      await signIn();
    } finally {
      inFlight.current = false;
    }
  }

  async function signIn() {
    setError(null);
    setNotice(null);

    if (!email.trim()) return setError(t("login.emailRequired"));
    if (!isValidEmail(email)) return setError(t("login.emailInvalid"));
    if (!password) return setError(t("login.passwordRequired"));

    setLoading(true);
    // PX 2.0: wait for the security check instead of asking to "confirm" a challenge that is not
    // on screen; only a real interaction / expiry / timeout is reported.
    const cap = await loginCaptcha.obtain();
    if (!cap.proceed) {
      setLoading(false);
      if (cap.messageKey !== "captcha.interaction") loginCaptcha.reset();
      return setError(t(cap.messageKey));
    }
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
      ...(cap.token ? { options: { captchaToken: cap.token } } : {}),
    });
    loginCaptcha.reset();

    if (signInError || !data.user) {
      setLoading(false);
      setError(t(authErrorKey(signInError?.message)));
      return;
    }

    // PX 2.0: "Painel inicial" — the first dashboard visit after THIS sign-in may open the team
    // panel (server-checked there). A marker only: it decides nothing about access.
    markSignIn();

    // Security Program Phase 2 — optional MFA: an account that enabled it confirms the 6-digit
    // code on /mfa before anything else (the database serves nothing to this AAL1 session).
    // Accounts without MFA continue exactly as before.
    if ((await mfaStep()) === "verify") {
      setLoading(false);
      navigate({ to: "/mfa", search: returnTo ? { returnTo } : {}, replace: true });
      return;
    }

    // Missão 3 (F2): the server records the IP (Cloudflare header only), enforces bans and says
    // where the person may go. Blocked → the same generic message, never the reason. Fail-closed:
    // only a confirmed active profile is allowed through; RLS remains the security layer.
    // VGLX: the Master Admin lands on the Command Center (role resolved server-side).
    const next = await finishSignIn(data.user.id, returnTo);
    setLoading(false);
    if (next.kind === "mfa") {
      navigate({ to: "/mfa", search: returnTo ? { returnTo } : {}, replace: true });
      return;
    }
    if (next.kind === "reactivate") {
      navigate({ to: "/reactivate", replace: true });
      return;
    }
    if (next.kind === "inactive") {
      setError(t("login.inactive"));
      return;
    }
    navigate({ to: next.to, replace: true });
  }

  async function handleForgot(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setNotice(null);

    if (!email.trim()) return setError(t("login.emailRequired"));
    if (!isValidEmail(email)) return setError(t("login.emailInvalid"));
    setLoading(true);
    const cap = await resetCaptcha.obtain();
    if (!cap.proceed) {
      setLoading(false);
      if (cap.messageKey !== "captcha.interaction") resetCaptcha.reset();
      return setError(t(cap.messageKey));
    }
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
      ...(cap.token ? { captchaToken: cap.token } : {}),
    });
    resetCaptcha.reset();
    setLoading(false);
    // The anti-bot check refused the request: nothing was sent, so never say it was.
    if (resetError && isCaptchaError(resetError.message)) {
      setError(t("captcha.failed"));
      return;
    }
    // Rate limits / transport failures are surfaced; account existence never is.
    if (resetError && resetError.status && resetError.status >= 429) {
      setError(t("login.genericError"));
      return;
    }
    // Generic message: never reveal whether the account exists.
    setNotice(t("login.forgotSent"));
  }

  const isForgot = mode === "forgot";

  return (
    <AuthLayout
      legalLinks
      title={isForgot ? t("login.forgotTitle") : t("login.title")}
      subtitle={isForgot ? t("login.forgotSubtitle") : t("login.subtitle")}
    >
      {gameproId ? (
        <p role="alert" className="mb-4 text-sm text-destructive" data-gamepro-id-login-result>
          {t("login.gameproId.failed")}
        </p>
      ) : null}
      {faceit ? (
        <p
          role="alert"
          data-faceit-login={faceit}
          className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive-foreground"
        >
          {t(`login.faceit.${faceit}` as TranslationKey)}
        </p>
      ) : null}
      {resuming ? (
        <p role="status" data-login-resuming className="mb-3 text-xs text-muted-foreground">
          {t("m2.login.resuming")}
        </p>
      ) : null}
      <SafeForm className="space-y-4" onSubmit={isForgot ? handleForgot : handleSignIn}>
        <div className="space-y-2">
          <Label htmlFor="email">{t("login.email")}</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder={t("login.emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={loading}
            required
          />
        </div>

        {!isForgot ? (
          <div className="space-y-2">
            <Label htmlFor="password">{t("login.password")}</Label>
            <PasswordInput
              id="password"
              name="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading}
              required
            />
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive-foreground"
          >
            {error}
          </p>
        ) : null}

        {notice ? (
          <p
            role="status"
            className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-xs leading-relaxed text-foreground"
          >
            {notice}
          </p>
        ) : null}

        {isForgot ? resetCaptcha.widget : loginCaptcha.widget}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading
            ? (isForgot ? resetCaptcha : loginCaptcha).status === "pending" ||
              (isForgot ? resetCaptcha : loginCaptcha).status === "loading"
              ? t("captcha.checking")
              : isForgot
                ? t("login.forgotSending")
                : t("login.loading")
            : isForgot
              ? t("login.forgotSubmit")
              : t("login.submit")}
        </Button>

        <Button
          type="button"
          variant="ghost"
          className="w-full"
          disabled={loading}
          onClick={() => {
            setMode(isForgot ? "signIn" : "forgot");
            setError(null);
            setNotice(null);
            setPassword("");
          }}
        >
          {isForgot ? t("login.backToLogin") : t("login.forgot")}
        </Button>
      </SafeForm>
      {!isForgot ? (
        <div className="mt-4 space-y-2">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            {t("login.faceit.or")}
            <span className="h-px flex-1 bg-border" />
          </div>
          <Button
            type="button"
            className="w-full"
            data-gamepro-id-login
            onClick={() => void startGameProIdSignIn({ returnTo })}
          >
            <img src={gameproSymbol} alt="" className="size-4" />
            {t("login.gameproId.continue")}
          </Button>
          {/* A full navigation: the server route sets the browser-binding cookie and redirects. */}
          <Button asChild variant="outline" className="w-full">
            <a href="/faceit/login" data-faceit-login-start>
              <FaceitIcon className="size-4" />
              {t("login.faceit.continue")}
            </a>
          </Button>
          <p className="text-center text-xs leading-relaxed text-muted-foreground">
            {t("login.faceit.note")}
          </p>
        </div>
      ) : null}
    </AuthLayout>
  );
}
