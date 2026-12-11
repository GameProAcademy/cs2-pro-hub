/**
 * PX 2.0 — after a sign-in (password, FACEIT, e-mail link; with or without the MFA step), the
 * FIRST authenticated page consumes the one-use marker. Only when that page is /dashboard (the
 * default landing) does the team panel open — and only if the player chose it AND the server
 * still says they are a member. A login that lands elsewhere (returnTo, a new FACEIT account on
 * /profile) consumes the marker without redirecting, so no later visit can be redirected.
 * Failures keep the personal dashboard; the login never waits for this. A stale "team" choice of
 * someone who is no longer a member is reset to "personal".
 */
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { MY_TEAM_STATE_KEY, toNavInput } from "@/components/team/useTeamNav";
import { supabase } from "@/integrations/supabase/client";
import {
  consumeSignIn,
  readStartPanel,
  START_PANEL_META_KEY,
  startPanelTarget,
} from "@/lib/startPanel";
import { getMyTeamState } from "@/lib/team/teamCore.functions";
import { teamNavMode } from "@/lib/team/teamNav";

export function useStartPanelRedirect(pathname: string): void {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!consumeSignIn() || pathname !== "/dashboard") return;
    let alive = true;
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const pref = readStartPanel(data.session?.user.user_metadata);
        if (pref !== "team") return;
        const state = await queryClient.fetchQuery({
          queryKey: MY_TEAM_STATE_KEY,
          queryFn: () => getMyTeamState(),
          staleTime: 30_000,
        });
        const member = teamNavMode(toNavInput(state)) === "member";
        const target = startPanelTarget({ pref, member });
        if (target && alive) {
          void navigate({ to: target, replace: true });
          return;
        }
        if (!member)
          await supabase.auth.updateUser({ data: { [START_PANEL_META_KEY]: "personal" } });
      } catch {
        /* the personal dashboard stays open: the safe default */
      }
    })();
    return () => {
      alive = false;
    };
    // Mount-only: the marker is consumed by the first page; later renders must not re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
