/**
 * CS2 PRO TIMES — G3 operator view (admin master only).
 *
 * `enabled` is read by THIS server process at request time (`teamFanoutEnabled()` reads
 * `process.env.TEAM_FANOUT_ENABLED` inside the call), the same process that runs the
 * post-projection hook. It is the proof that the published app sees the flag.
 * The recent distributions are aggregated per team upload: states and reason codes only — no
 * SteamID, e-mail, user id or token ever leaves the server.
 */
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { TeamResult } from "@/lib/team/teamCore.functions";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface FanoutUploadSummary {
  at: string;
  teamName: string;
  /** "projected": 2, "already_present": 1, "skipped/OTHER_SIDE": 1, "failed/RPC_ERROR": 1 … */
  results: Record<string, number>;
}

export interface FanoutStatus {
  enabled: boolean;
  /** team demos registered in the last 30 days (with or without distributions) */
  teamDemos30d: number;
  recent: FanoutUploadSummary[];
}

export const adminTeamFanoutStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<TeamResult<FanoutStatus>> => {
    const { data: isAdmin } = await (context.supabase as Db).rpc("is_admin_master", {
      _user_id: context.userId,
    });
    if (isAdmin !== true) return { ok: false, error: "TEAM_FORBIDDEN" };
    const { teamFanoutEnabled } = await import("@/lib/team/teamFanout.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as Db;
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
    const [{ count }, { data: rows }] = await Promise.all([
      admin
        .from("team_demo_uploads")
        .select("upload_id", { count: "exact", head: true })
        .gte("created_at", since),
      admin
        .from("team_demo_distributions")
        .select("upload_id, state, reason, at, team:teams(name)")
        .gte("at", since)
        .order("at", { ascending: false })
        .limit(500),
    ]);
    const byUpload = new Map<string, FanoutUploadSummary>();
    for (const r of (rows ?? []) as Array<Record<string, unknown>>) {
      const key = r["upload_id"] as string;
      const e = byUpload.get(key) ?? {
        at: r["at"] as string,
        teamName: ((r["team"] as { name?: string } | null)?.name ?? "—") as string,
        results: {},
      };
      const label = `${r["state"] as string}${r["reason"] ? `/${r["reason"] as string}` : ""}`;
      e.results[label] = (e.results[label] ?? 0) + 1;
      if ((r["at"] as string) > e.at) e.at = r["at"] as string;
      byUpload.set(key, e);
    }
    return {
      ok: true,
      data: {
        enabled: teamFanoutEnabled(),
        teamDemos30d: count ?? 0,
        recent: [...byUpload.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20),
      },
    };
  });
