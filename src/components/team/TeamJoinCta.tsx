/**
 * UX 1.1 — public team page call to action for visitors WITHOUT a session (owner request,
 * 2026-12-12). Next to the recruiting badge:
 *  - recruiting → "Quero fazer parte deste time"
 *  - not recruiting → "Entrar em contato com o time"
 * Both open a CS2-styled dialog explaining that applying to / contacting a team needs a CS2 INSIGHTS
 * account and player profile first, with "Criar minha conta" (/register) and "Já tenho conta"
 * (/login). Texts follow the page's selected language. Signed-in users never see it (they use the
 * app's own Buscar Times flow). Nothing is sent and no team data is touched: it only explains and
 * links.
 */
import { Link } from "@tanstack/react-router";
import { ArrowRight, MessageSquare, UserPlus } from "lucide-react";
import { useState } from "react";

import { useSignedIn } from "@/components/team/PublicTeamShell";
import { TeamBannerArt } from "@/components/team/TeamBannerArt";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT, type TranslationKey } from "@/i18n";
import { fill } from "@/lib/format";
import { cn } from "@/lib/utils";

type Mode = "join" | "contact";

const STEPS: Record<Mode, TranslationKey[]> = {
  join: ["team.cta.step.account", "team.cta.step.profile", "team.cta.step.apply"],
  contact: ["team.cta.step.account", "team.cta.step.profile", "team.cta.step.contact"],
};

export function TeamJoinCta({
  team,
}: {
  team: {
    slug: string;
    name: string;
    tag: string | null;
    logoUrl: string | null;
    bannerUrl: string | null;
    recruiting: boolean;
  };
}) {
  const t = useT();
  const signedIn = useSignedIn();
  const [open, setOpen] = useState(false);
  if (signedIn) return null;
  const mode: Mode = team.recruiting ? "join" : "contact";
  const Icon = mode === "join" ? UserPlus : MessageSquare;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex min-h-10 w-fit shrink-0 items-center gap-2 rounded-md px-4 text-sm font-bold uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          mode === "join"
            ? "bg-primary text-primary-foreground hover:bg-primary/90"
            : "border border-primary/60 bg-background/70 text-primary hover:bg-primary/10",
        )}
        data-team-join-cta={mode}
      >
        <Icon className="size-4" aria-hidden />
        {t(mode === "join" ? "team.cta.join" : "team.cta.contact")}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-w-lg overflow-hidden border-primary/40 p-0"
          data-team-join-dialog={mode}
        >
          <TeamBannerArt bannerUrl={team.bannerUrl} seed={team.slug} className="h-32">
            <div className="relative flex h-full items-end gap-3 px-5 pb-4">
              <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-primary/60 bg-background shadow-[0_0_24px_-6px_var(--primary)]">
                {team.logoUrl ? (
                  <img src={team.logoUrl} alt="" className="size-full object-cover" />
                ) : (
                  <Icon className="size-6 text-primary" aria-hidden />
                )}
              </span>
              <div className="min-w-0">
                <p className="font-mono text-xs uppercase tracking-[0.22em] text-primary">
                  {t(mode === "join" ? "team.pub.recruiting" : "team.pub.notRecruiting")}
                </p>
                <p className="truncate font-display text-xl font-bold uppercase tracking-wide text-foreground">
                  {team.name}
                  {team.tag ? <span className="ml-1.5 text-primary">[{team.tag}]</span> : null}
                </p>
              </div>
            </div>
            <span
              aria-hidden
              className="pointer-events-none absolute right-3 top-3 size-6 rounded-tr-md border-r-2 border-t-2 border-primary/60"
            />
          </TeamBannerArt>
          <div className="space-y-5 p-5">
            <DialogHeader className="space-y-2 text-left">
              <DialogTitle className="font-display text-2xl font-bold uppercase tracking-wide">
                {t(mode === "join" ? "team.cta.join" : "team.cta.contact")}
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                {fill(t(mode === "join" ? "team.cta.joinBody" : "team.cta.contactBody"), {
                  team: team.name,
                })}
              </DialogDescription>
            </DialogHeader>
            <ol className="space-y-2" data-team-join-steps>
              {STEPS[mode].map((k, i) => (
                <li
                  key={k}
                  className="flex items-center gap-3 rounded-lg border border-border bg-background/60 px-3 py-2.5"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-primary/60 font-mono text-xs font-bold text-primary">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="text-sm text-foreground">{t(k)}</span>
                </li>
              ))}
            </ol>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Link
                to="/register"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-5 text-sm font-bold uppercase tracking-wide text-primary-foreground hover:bg-primary/90"
                data-team-join-register
              >
                {t("team.cta.register")}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link
                to="/login"
                className="inline-flex min-h-11 items-center justify-center rounded-md px-3 text-sm font-semibold text-muted-foreground hover:text-primary sm:ml-auto"
                data-team-join-login
              >
                {t("team.cta.login")}
              </Link>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
