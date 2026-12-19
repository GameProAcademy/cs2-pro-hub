import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { TeamConsent } from "@/components/team/TeamConsent";
import { supabase } from "@/integrations/supabase/client";
import { useT, type TranslationKey } from "@/i18n";
import { TEAM_CONSENT_VERSION, type TeamErrorCode } from "@/lib/team/teamCore";
import { acceptInviteToken, getInvitePreview } from "@/lib/team/teamInvites.functions";

/**
 * CS2 PRO TIMES — public landing of an invite link (e-mail / WhatsApp / copied link).
 * Anyone with the link sees the team name, tag and role. Joining needs a CS2 INSIGHTS account:
 * signed-out visitors are sent to login/register and come back here (`returnTo`).
 */
export const Route = createFileRoute("/team/invite/$token")({
  head: () => ({
    meta: [{ title: "Convite de time — CS2 INSIGHTS" }, { name: "robots", content: "noindex" }],
  }),
  component: InviteLanding,
});

function InviteLanding() {
  const t = useT();
  const navigate = useNavigate();
  const { token } = Route.useParams();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<TeamErrorCode | null>(null);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
  }, []);
  const preview = useQuery({
    queryKey: ["team", "invite-preview", token],
    queryFn: () => getInvitePreview({ data: { token } }),
  });
  const accept = useMutation({
    mutationFn: () => acceptInviteToken({ data: { token, consentVersion: TEAM_CONSENT_VERSION } }),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      void navigate({ to: "/team" });
    },
  });
  const returnTo = `/team/invite/${token}`;
  const p = preview.data;
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-6 p-6">
      <p className="font-display text-sm font-semibold uppercase tracking-[0.2em] text-primary">
        CS2 INSIGHTS · {t("team.eyebrow")}
      </p>
      {preview.isLoading || signedIn === null ? (
        <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />
      ) : !p || p.state !== "OK" ? (
        <section
          className="rounded-xl border border-border bg-card p-6"
          data-invite-state={p?.state ?? "INVALID"}
        >
          <h1 className="font-display text-2xl font-bold text-foreground">
            {t("team.inv.landing.unavailable")}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {t(`team.inv.landing.state.${p?.state ?? "INVALID"}` as TranslationKey)}
          </p>
        </section>
      ) : (
        <section
          className="space-y-4 rounded-xl border border-border bg-card p-6"
          data-invite-state="OK"
        >
          <h1 className="font-display text-3xl font-bold uppercase tracking-wide text-foreground">
            {p.teamName}
            {p.teamTag ? <span className="ml-2 text-muted-foreground">[{p.teamTag}]</span> : null}
          </h1>
          <p className="text-sm text-foreground">
            {t("team.inv.landing.invited")}{" "}
            {t(p.role === "coach" ? "team.inv.asCoach" : "team.inv.asPlayer")}
          </p>
          {signedIn ? (
            <>
              <TeamConsent checked={consent} onChange={setConsent} />
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {t(`team.err.${error}` as TranslationKey)}
                </p>
              ) : null}
              <button
                type="button"
                disabled={!consent || accept.isPending}
                onClick={() => accept.mutate()}
                className="min-h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                data-invite-accept
              >
                {t("team.inv.accept")}
              </button>
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{t("team.inv.landing.needAccount")}</p>
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/login"
                  search={{ returnTo }}
                  className="inline-flex min-h-10 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground"
                >
                  {t("team.inv.landing.login")}
                </Link>
                <Link
                  to="/register"
                  className="inline-flex min-h-10 items-center rounded-md border border-border px-4 text-sm font-semibold text-foreground"
                  onClick={() => {
                    try {
                      sessionStorage.setItem("cs2pro.teamInvite", returnTo);
                    } catch {
                      /* storage unavailable: the user can reopen the link */
                    }
                  }}
                >
                  {t("team.inv.landing.register")}
                </Link>
              </div>
              <p className="text-xs text-muted-foreground">{t("team.inv.landing.reopen")}</p>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
