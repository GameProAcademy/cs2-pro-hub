/**
 * CS2 PRO TIMES — frame of the public team pages (visitors without an account included).
 * Same top bar as the public player profile (/p/$publicId): brand, language selector and the
 * call to action — here "Criar o meu Time no CS2 INSIGHTS".
 */
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import { LanguageSelector } from "@/components/common/LanguageSelector";
import { Brand } from "@/components/layout/Brand";
import { Button } from "@/components/ui/button";
import { useT, type TranslationKey } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";

/**
 * Where "Criar o meu Time no CS2 INSIGHTS" leads. A visitor without a session starts at sign-up (a team
 * needs a player account first). A signed-in user goes to the existing team activation flow, whose
 * own gate (PlayerOnlyGate + server checks) sends members of a team back to /team — so the button
 * can never create a second team or bypass the membership rules.
 */
export function teamCtaTarget(signedIn: boolean): "/team/activate" | "/register" {
  return signedIn ? "/team/activate" : "/register";
}

export function useSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let alive = true;
    void supabase.auth
      .getSession()
      .then(({ data }) => alive && setSignedIn(Boolean(data.session)))
      .catch(() => undefined);
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) =>
      setSignedIn(Boolean(session)),
    );
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);
  return signedIn;
}

export function CreateTeamCta() {
  const t = useT();
  const signedIn = useSignedIn();
  return (
    <>
      {/* kept from the previous team page: a way back in for visitors who already have an account */}
      {signedIn ? null : (
        <Link
          to="/login"
          className="hidden text-sm font-semibold text-muted-foreground hover:text-primary sm:inline"
          data-public-login
        >
          {t("team.inv.landing.login")}
        </Link>
      )}
      <Button asChild variant="outline" size="sm" className="shrink-0">
        <Link
          to={teamCtaTarget(signedIn)}
          data-team-create-cta={signedIn ? "activate" : "register"}
        >
          {t("m3.tp.cta" as TranslationKey)}
        </Link>
      </Button>
    </>
  );
}

export function PublicTeamShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3" data-public-topbar>
          {/* Brand is itself a link: never wrap it in another <a> (React #418). */}
          <Brand to="/" />
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            <LanguageSelector compact className="shrink-0" />
            <CreateTeamCta />
          </div>
        </div>
        <main>{children}</main>
      </div>
    </div>
  );
}
