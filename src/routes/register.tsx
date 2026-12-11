import { signupPrecheck } from "@/lib/account/accountLifecycle.functions";
import { TERMS_VERSION } from "@/lib/legal/legalContent";
import { MARKETING_CONSENT_VERSION } from "@/lib/marketing/provider";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { AuthLayout } from "@/components/layout/AuthLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CountrySelect } from "@/components/profile/CountrySelect";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { FaceitIcon } from "@/components/brand/BrandIcons";
import { fill } from "@/lib/format";
import { passwordLevel, passwordScore } from "@/lib/passwordStrength";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { MIN_PASSWORD_LENGTH, isValidEmail, signUpErrorKey } from "@/lib/auth";
import {
  GOAL_CODES,
  PLATFORM_CODES,
  detectCountryCode,
  goalLabelKey,
  platformLabelKey,
  LEVEL_CODES,
  levelLabelKey,
} from "@/lib/profile/taxonomy";
import { SafeForm } from "@/components/common/SafeForm";
import { useTurnstile } from "@/components/security/Turnstile";

export const Route = createFileRoute("/register")({
  head: () => ({
    meta: [
      { title: "Criar conta — CS2 PRO AI COACH" },
      {
        name: "description",
        content:
          "Crie sua conta no CS2 PRO AI COACH para analisar suas partidas de CS2 e receber um plano de treinamento.",
      },
      { property: "og:title", content: "Criar conta — CS2 PRO AI COACH" },
      {
        property: "og:description",
        content: "Cadastre-se para transformar seus dados de partida em evolução competitiva.",
      },
    ],
  }),
  component: RegisterPage,
});

const METER: Record<number, string> = {
  1: "bg-destructive",
  2: "bg-warning",
  3: "bg-primary/70",
  4: "bg-primary",
};
const LEVEL_TEXT: Record<string, string> = {
  weak: "text-destructive",
  fair: "text-warning",
  good: "text-primary/80",
  strong: "text-primary",
};

function RegisterPage() {
  const t = useT();
  const { locale } = useI18n();
  const navigate = useNavigate();

  // Security Program Phase 3 — Turnstile; verified by the auth server (Lovable Cloud CAPTCHA).
  const captcha = useTurnstile("signup");
  const [name, setName] = useState("");
  const [nickname, setNickname] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  // Detected once as a DEFAULT only; the user can always change it.
  // The detection reads navigator/Intl, so it must run AFTER hydration —
  // doing it in the state initializer makes SSR and the first client render
  // disagree (hydration mismatch).
  const [country, setCountry] = useState<string>("");
  useEffect(() => {
    setCountry((current) => current || (detectCountryCode() ?? ""));
  }, []);
  const [level, setLevel] = useState("");
  const [platform, setPlatform] = useState("");
  const [goal, setGoal] = useState("");

  // Owner's decision (2026-12-10): both boxes start checked. They are independent: the e-mail
  // box only controls marketing consent; the Terms box only records acceptance of the Terms and
  // is required to create the account (marketing is never a condition).
  const [marketingOptIn, setMarketingOptIn] = useState(true);
  const [termsAccepted, setTermsAccepted] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState(false);

  const score = passwordScore(password);
  const pwLevel = passwordLevel(password);
  const mismatch = confirm.length > 0 && password !== confirm;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);

    if (!email.trim()) return setError(t("login.emailRequired"));
    if (!isValidEmail(email)) return setError(t("login.emailInvalid"));
    if (password.length < MIN_PASSWORD_LENGTH) return setError(t("register.passwordMin"));
    if (password !== confirm) return setError(t("register.passwordMismatch"));
    if (!termsAccepted) return setError(t("m3.legal.termsRequired" as TranslationKey));
    setLoading(true);
    // PX 2.0: wait for the security check; report only a real interaction / expiry / timeout.
    const cap = await captcha.obtain();
    if (!cap.proceed) {
      setLoading(false);
      if (cap.messageKey !== "captcha.interaction") captcha.reset();
      return setError(t(cap.messageKey));
    }
    // Missão 3 (F2): advisory ban check (generic answer, never which indicator); the binding
    // enforcement happens at sign-in on the server.
    const pre = await signupPrecheck({ data: { email: email.trim(), termsAccepted } }).catch(
      () => ({ ok: true }),
    );
    if (!pre.ok) {
      setLoading(false);
      return setError(t("m3.account.signupBlocked" as TranslationKey));
    }
    // The existing database trigger creates profiles/player_profiles from this
    // metadata — no extra insert is performed here.
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        ...(cap.token ? { captchaToken: cap.token } : {}),
        emailRedirectTo: window.location.origin,
        data: {
          display_name: name.trim() || nickname.trim() || email.split("@")[0],
          nickname: nickname.trim() || null,
          country: country.trim() || null,
          current_level: level || null,
          main_platform: platform || null,
          competitive_goal: goal || null,
          locale,
          ...(marketingOptIn
            ? { marketing_opt_in: "true", marketing_consent_version: MARKETING_CONSENT_VERSION }
            : {}),
          // recorded in terms_acceptances (version + time), separately from marketing
          terms_accepted: "true",
          terms_version: TERMS_VERSION,
          terms_default_checked: "true",
        },
      },
    });
    captcha.reset();

    if (signUpError) {
      setLoading(false);
      setError(t(signUpErrorKey(signUpError.message)));
      return;
    }

    setLoading(false);

    // No session means email confirmation is required.
    if (!data.session) {
      setConfirmEmail(true);
      return;
    }

    navigate({ to: "/dashboard", replace: true });
  }

  if (confirmEmail) {
    return (
      <AuthLayout legalLinks title={t("register.successTitle")} subtitle={t("register.checkEmail")}>
        <Button asChild className="w-full">
          <Link to="/login">{t("register.signIn")}</Link>
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      legalLinks
      title={t("register.title")}
      subtitle={t("register.subtitle")}
      footer={
        <span className="text-muted-foreground">
          {t("register.hasAccount")}{" "}
          <Link to="/login" className="font-medium text-primary hover:underline">
            {t("register.signIn")}
          </Link>
        </span>
      }
    >
      {/* VGL 5.3 (9): sign up with FACEIT — same server flow as "Continue with FACEIT" on the
          login page: a NEW account is created only with a FACEIT-verified e-mail nobody uses,
          FACEIT comes already connected and a first sync is queued. */}
      <div className="mb-5 space-y-3">
        <Button asChild variant="outline" className="w-full gap-2">
          <a href="/faceit/login" data-faceit-signup>
            <FaceitIcon className="size-4" />
            {t("vgl53.register.faceit")}
          </a>
        </Button>
        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          {t("vgl53.register.faceitNote")}
        </p>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-border" />
          {t("login.faceit.or")}
          <span className="h-px flex-1 bg-border" />
        </div>
      </div>
      <SafeForm className="space-y-4" onSubmit={handleSubmit}>
        <div className="space-y-2">
          <Label htmlFor="name">{t("register.name")}</Label>
          <Input
            id="name"
            autoComplete="name"
            placeholder={t("vgl53.register.namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={loading}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="nickname">{t("register.nickname")}</Label>
          <Input
            id="nickname"
            autoComplete="nickname"
            placeholder={t("vgl53.register.nickPlaceholder")}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            disabled={loading}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">{t("register.email")}</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder={t("login.emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={loading}
            required
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="password">{t("register.password")}</Label>
            <PasswordInput
              id="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading}
              aria-describedby="password-strength"
              aria-invalid={password.length > 0 && password.length < MIN_PASSWORD_LENGTH}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm">{t("register.confirmPassword")}</Label>
            <PasswordInput
              id="confirm"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              disabled={loading}
              aria-describedby="password-match"
              aria-invalid={mismatch}
              required
            />
            {mismatch ? (
              <p id="password-match" className="text-xs text-destructive" data-password-mismatch>
                {t("register.passwordMismatch")}
              </p>
            ) : null}
          </div>
        </div>
        {/* VGL 5.3 (9): live strength meter + the minimum rule, shown while typing. */}
        <div id="password-strength" className="space-y-1.5" data-password-level={pwLevel}>
          <div className="grid grid-cols-4 gap-1" aria-hidden>
            {[1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className={cn(
                  "h-1.5 rounded-full transition-colors duration-300",
                  i <= score ? METER[score] : "bg-muted",
                )}
              />
            ))}
          </div>
          <p className="flex flex-wrap justify-between gap-2 text-xs">
            <span
              className={pwLevel === "tooShort" ? "text-destructive" : "text-muted-foreground"}
              data-password-min
            >
              {fill(t("vgl53.register.minRule"), { n: MIN_PASSWORD_LENGTH })}
            </span>
            {pwLevel !== "empty" && pwLevel !== "tooShort" ? (
              <span className={cn("font-medium", LEVEL_TEXT[pwLevel])}>
                {t(`vgl53.register.strength.${pwLevel}` as TranslationKey)}
              </span>
            ) : null}
          </p>
        </div>

        <div className="rounded-lg border border-border p-4">
          <p className="mb-3 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            {t("register.optional")}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="country">{t("register.country")}</Label>
              <CountrySelect
                id="country"
                value={country || null}
                onChange={setCountry}
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="level">{t("register.level")}</Label>
              <Select value={level} onValueChange={setLevel} disabled={loading}>
                <SelectTrigger id="level">
                  <SelectValue placeholder={t("register.select")} />
                </SelectTrigger>
                <SelectContent>
                  {LEVEL_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {t(levelLabelKey(code))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="platform">{t("register.platform")}</Label>
              <Select value={platform} onValueChange={setPlatform} disabled={loading}>
                <SelectTrigger id="platform">
                  <SelectValue placeholder={t("register.select")} />
                </SelectTrigger>
                <SelectContent>
                  {PLATFORM_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {t(platformLabelKey(code))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="goal">{t("register.goal")}</Label>
              <Select value={goal} onValueChange={setGoal} disabled={loading}>
                <SelectTrigger id="goal">
                  <SelectValue placeholder={t("register.select")} />
                </SelectTrigger>
                <SelectContent>
                  {GOAL_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {t(goalLabelKey(code))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive-foreground"
          >
            {error}
          </p>
        ) : null}

        <div className="space-y-3 rounded-lg border border-border bg-background/40 p-3">
          <label
            className="flex items-start gap-3 text-sm text-muted-foreground"
            data-marketing-consent
          >
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              aria-describedby="signup-marketing-text"
            />
            <span id="signup-marketing-text">
              {t("m3.marketing.signupShort" as TranslationKey)}
            </span>
          </label>
          <div className="border-t border-border" aria-hidden />
          <label
            className="flex items-start gap-3 text-sm text-muted-foreground"
            data-terms-consent
          >
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              required
              aria-required="true"
              aria-describedby="signup-terms-text"
            />
            <span id="signup-terms-text">{t("m3.legal.termsAgree" as TranslationKey)}</span>
          </label>
        </div>
        {captcha.widget}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? t("register.submitting") : t("register.submit")}
        </Button>
      </SafeForm>
    </AuthLayout>
  );
}
