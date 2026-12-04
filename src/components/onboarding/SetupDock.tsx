/**
 * ONBOARDING 1.0 — what a not-yet-activated player sees outside /setup: a slim dock with the
 * real progress (server state) and the way back to the setup. And the gate's error state, which
 * never unlocks anything: retry or sign out.
 */
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { LogOut, RefreshCw } from "lucide-react";

import { GameIcon } from "@/components/common/GameIcon";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { signOutEverywhere } from "@/lib/auth";
import { fill } from "@/lib/format";
import type { ActivationState } from "@/lib/onboarding.functions";

export function SetupDock({ state }: { state: ActivationState }) {
  const t = useT();
  return (
    <div
      role="region"
      aria-label={t("act.dock.label")}
      data-setup-dock
      className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-2xl flex-wrap items-center gap-3 rounded-xl border border-primary/40 bg-background/90 px-4 py-3 shadow-[0_12px_40px_-12px_var(--primary)] backdrop-blur-md lg:bottom-6 lg:left-[calc(16rem+1.5rem)]"
    >
      <GameIcon name="rounds" className="size-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-primary">
          {t("act.dock.eyebrow")}
        </p>
        <p className="text-sm text-foreground" data-setup-dock-count>
          {fill(t("act.progress"), { n: state.validMatches, total: state.required })}
        </p>
      </div>
      <Button asChild size="sm">
        <Link to="/setup">{t("act.dock.cta")}</Link>
      </Button>
    </div>
  );
}

export function ActivationError({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6" role="alert">
      <div className="surface-panel max-w-md rounded-xl border border-border p-6 text-center">
        <GameIcon name="alert" className="mx-auto size-8 text-warning" />
        <h1 className="mt-3 font-display text-lg font-semibold uppercase tracking-wide">
          {t("act.error.title")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("act.error.body")}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button onClick={onRetry} className="gap-2">
            <RefreshCw className="size-4" aria-hidden />
            {t("act.error.retry")}
          </Button>
          <Button
            variant="outline"
            className="gap-2"
            onClick={async () => {
              await queryClient.cancelQueries();
              queryClient.clear();
              await signOutEverywhere();
              navigate({ to: "/login", replace: true });
            }}
          >
            <LogOut className="size-4" aria-hidden />
            {t("nav.logout")}
          </Button>
        </div>
      </div>
    </div>
  );
}
