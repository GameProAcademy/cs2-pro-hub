/**
 * CS2 PRO TIMES — loads the canonical events for `pairChemistry` (server only). SteamIDs are
 * used here to join `round_events` to `match_participants` and never leave the server: the pure
 * function only sees participant keys and member ids. Reads at most CHEMISTRY_MAX_MATCHES recent
 * team matches, one match per query, so no PostgREST row cap can silently truncate a match.
 */
import {
  pairChemistry,
  type ChemEvent,
  type ChemMatch,
  type PairChemistry,
  type Side,
} from "@/lib/team/pairChemistry";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const CHEMISTRY_MAX_MATCHES = 20;

export interface ChemistryInput {
  matchId: string;
  /** member id -> participant key in that match */
  memberKeys: Map<string, string>;
}

export async function loadPairChemistry(
  admin: Db,
  input: ChemistryInput[],
): Promise<PairChemistry[]> {
  const chosen = input.filter((m) => m.memberKeys.size >= 2).slice(0, CHEMISTRY_MAX_MATCHES);
  const matches = await Promise.all(
    chosen.map(async (m): Promise<ChemMatch | null> => {
      const [{ data: parts }, { data: rp }, { data: ev }, { data: rounds }] = await Promise.all([
        admin
          .from("match_participants")
          .select("participant_key, steam_id64")
          .eq("match_id", m.matchId)
          .limit(40),
        admin
          .from("round_players")
          .select("round_number, participant_key, side")
          .eq("match_id", m.matchId)
          .limit(2000),
        admin
          .from("round_events")
          .select(
            "round_number, time_seconds, event_type, actor_steam_id, victim_steam_id, assister_steam_id, data",
          )
          .eq("match_id", m.matchId)
          .in("event_type", ["kill", "flash"])
          .limit(5000),
        admin.from("match_rounds").select("round_number").eq("match_id", m.matchId).limit(100),
      ]);
      const keyOfSteam = new Map<string, string>();
      for (const p of (parts ?? []) as Array<Record<string, unknown>>)
        if (p["steam_id64"] && p["participant_key"])
          keyOfSteam.set(String(p["steam_id64"]), String(p["participant_key"]));
      if (!keyOfSteam.size) return null;
      const side = new Map<string, Side>();
      for (const r of (rp ?? []) as Array<Record<string, unknown>>) {
        const s = String(r["side"] ?? "").toLowerCase();
        if (s === "ct" || s === "t") side.set(`${r["round_number"]}|${r["participant_key"]}`, s);
      }
      const tok = (steam: unknown) => (steam ? (keyOfSteam.get(String(steam)) ?? null) : null);
      const events: ChemEvent[] = [];
      for (const e of (ev ?? []) as Array<Record<string, unknown>>) {
        if (e["time_seconds"] === null || e["time_seconds"] === undefined) continue;
        const data = (e["data"] as Record<string, unknown> | null) ?? {};
        events.push({
          round: Number(e["round_number"]),
          t: Number(e["time_seconds"]),
          type: e["event_type"] === "kill" ? "kill" : "flash",
          actor: tok(e["actor_steam_id"]),
          victim: tok(e["victim_steam_id"]),
          assister: tok(e["assister_steam_id"]),
          duration: data["flash_duration"] === undefined ? null : Number(data["flash_duration"]),
        });
      }
      const members: Record<string, string> = {};
      for (const [memberId, key] of m.memberKeys) if (key) members[key] = memberId;
      return {
        members,
        side: (round, token) => side.get(`${round}|${token}`) ?? null,
        rounds: ((rounds ?? []) as Array<Record<string, unknown>>).map((r) =>
          Number(r["round_number"]),
        ),
        events,
      };
    }),
  );
  return pairChemistry(matches.filter((m): m is ChemMatch => m !== null));
}
