import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { useI18n, useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { GAMEPRO_ID_ISSUER } from "@/lib/gameproId/config";

/**
 * GamePro paywall (authenticated area). The decision is the database's (`my_insights_access`): mode 'open'
 * (today) always grants; mode 'gamepro' requires the Pass. Account pages stay reachable without it so the
 * person can manage the account, security and support. The server enforces the same rule on processing
 * and AI Coach (requireInsightsAccess); this gate is the routing, not the security boundary.
 */
export const PASS_FREE_PATHS = [
  "/profile",
  "/settings/security",
  "/connected-accounts",
  "/support",
  "/notifications",
] as const;

export function passFreePath(pathname: string): boolean {
  return PASS_FREE_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export const INSIGHTS_ACCESS_QUERY_KEY = ["insights-access"] as const;

export function PassGate({ pathname, children }: { pathname: string; children: ReactNode }) {
  const access = useQuery({
    queryKey: INSIGHTS_ACCESS_QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_insights_access" as never);
      if (error) throw error;
      return data as unknown as string;
    },
    staleTime: 60_000,
  });
  // Unknown (loading/failed) never unlocks a paid page; free pages render anyway.
  if (passFreePath(pathname) || access.data === "granted") return <>{children}</>;
  if (access.isLoading) return null;
  return <PassRequired />;
}

export function PassRequired() {
  const t = useT();
  const { locale } = useI18n();
  return (
    <div
      role="status"
      data-pass-required
      className="mx-auto mt-16 max-w-lg rounded-2xl border border-border bg-card/80 p-6 text-center"
    >
      <p className="font-semibold text-primary">{t("pass.requiredTitle")}</p>
      <p className="mt-2 text-sm text-muted-foreground">{t("pass.requiredBody")}</p>
      <a
        href={`${GAMEPRO_ID_ISSUER}/account/subscription?lang=${encodeURIComponent(locale)}`}
        className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 font-semibold text-primary-foreground"
      >
        {t("pass.subscribe")}
      </a>
    </div>
  );
}
