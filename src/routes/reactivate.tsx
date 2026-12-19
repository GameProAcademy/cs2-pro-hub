/**
 * Missão 3 (F2) — the restricted session of an account deactivated for 30-day inactivity.
 *
 * Only reachable with a valid session whose account is inactive for INACTIVITY (server:
 * my_reactivation_state). The only things possible here: upload a demo (the existing upload
 * panel and pipeline, unchanged) and ask the server to reactivate. The server reactivates ONLY
 * when a demo of this account, created after the deactivation, finished processing attached to
 * the player (reactivate_my_account) — there is no other way back for this kind of deactivation.
 * Accounts deactivated by an administrator or a ban never get here.
 */
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";

import { NavigateOnce } from "@/components/common/NavigateOnce";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { DemoIngestPanel } from "@/components/pipeline/DemoIngestPanel";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useT, type TranslationKey } from "@/i18n";
import {
  getMyReactivationState,
  reactivateMyAccount,
} from "@/lib/account/accountLifecycle.functions";

const tk = (k: string) => k as TranslationKey;

export const Route = createFileRoute("/reactivate")({
  ssr: false,
  head: () => ({ meta: [{ title: "Reativar conta — CS2 INSIGHTS" }] }),
  component: ReactivatePage,
});

function ReactivatePage() {
  const t = useT();
  const navigate = useNavigate();
  const state = useQuery({
    queryKey: ["account", "reactivation"],
    queryFn: async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) return { session: false, eligible: false };
      const r = await getMyReactivationState();
      return { session: true, eligible: r.eligible };
    },
  });
  const [checking, setChecking] = useState(false);
  const [notYet, setNotYet] = useState(false);
  if (state.isPending)
    return (
      <AuthLayout title={t(tk("m3.account.reactivateTitle"))}>
        <Loader2
          className="mx-auto size-6 animate-spin text-primary motion-reduce:animate-none"
          aria-hidden
        />
      </AuthLayout>
    );
  if (!state.data?.session || !state.data.eligible) return <NavigateOnce to="/login" replace />;
  const check = async () => {
    setChecking(true);
    setNotYet(false);
    try {
      const r = await reactivateMyAccount();
      if (r.reactivated) {
        navigate({ to: "/dashboard", replace: true });
        return;
      }
      setNotYet(true);
    } finally {
      setChecking(false);
    }
  };
  return (
    <AuthLayout
      title={t(tk("m3.account.reactivateTitle"))}
      subtitle={t(tk("m3.account.reactivateBody"))}
      footer={
        <button
          type="button"
          className="text-sm text-muted-foreground hover:text-foreground"
          onClick={() =>
            void supabase.auth.signOut().then(() => navigate({ to: "/login", replace: true }))
          }
        >
          {t(tk("m3.account.signOut"))}
        </button>
      }
    >
      <div className="space-y-4" data-reactivate>
        <DemoIngestPanel />
        <Button
          className="w-full gap-2"
          disabled={checking}
          onClick={() => void check()}
          data-reactivate-check
        >
          {checking ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <RotateCcw className="size-4" aria-hidden />
          )}
          {t(tk("m3.account.reactivateCheck"))}
        </Button>
        {notYet ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t(tk("m3.account.reactivateNotYet"))}
          </p>
        ) : null}
      </div>
    </AuthLayout>
  );
}
