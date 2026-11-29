/**
 * VGL 6.0 — compact wire format for the Arsenal rows (tuples, not objects) and the server-side
 * loader shared by the owner's pages and the public profile. The loader only ever reads the
 * given user's own (match, participant) pairs.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ArsenalKillRow, ArsenalMatchMeta, ArsenalUsageRow } from "./arsenal";

export const ARSENAL_MAX_MATCHES = 60;

type K = [
  string, // matchId
  number | null, // round
  number | null, // tick
  string | null, // actor
  string | null, // victim
  string | null, // weapon
  boolean | null, // headshot
  number | null, // distance
  string | null, // hitgroup
  boolean | null, // wallbang
  boolean | null, // noscope
  boolean | null, // thru smoke
  boolean | null, // in air
  string | null, // actor side
  string | null, // victim side
  string | null, // other player's nickname
  string, // me
];
type U = [
  "shot" | "damage" | "team_damage",
  string,
  number | null,
  string | null,
  string | null,
  string | null,
  string | null,
  number,
  number | null,
];

export interface ArsenalPayload {
  metas: ArsenalMatchMeta[];
  k: K[];
  u: U[];
  /** Own matches with no event layer (native FACEIT / other sources) — NOT_MEASURED. */
  importedMatches: number;
  /** Own demo matches older than the window (only the latest ARSENAL_MAX_MATCHES are read). */
  capped: number;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

export function decodeKills(rows: readonly K[]): ArsenalKillRow[] {
  return rows.map((r) => ({
    matchId: r[0],
    round: r[1],
    tick: r[2],
    actor: r[3],
    victim: r[4],
    weapon: r[5],
    headshot: r[6],
    distance: r[7],
    hitgroup: r[8],
    wallbang: r[9],
    noscope: r[10],
    thruSmoke: r[11],
    inAir: r[12],
    actorSide: r[13],
    victimSide: r[14],
    otherName: r[15],
    me: r[16],
  }));
}

export function decodeUsage(rows: readonly U[]): ArsenalUsageRow[] {
  return rows.map((r) => ({
    kind: r[0],
    matchId: r[1],
    round: r[2],
    side: r[3],
    weapon: r[4],
    shotWeapon: r[5],
    hitgroup: r[6],
    events: r[7],
    damage: r[8],
  }));
}

/**
 * Reads the Arsenal rows for `userId`'s own demo matches (or one of them). `db` is the caller's
 * session client (RLS applies) or, for the public profile only, the service client — in both
 * cases the pairs come from `userId`'s own player profiles, never from the request.
 */
export async function loadArsenalPayload(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: SupabaseClient<any>,
  userId: string,
  onlyMatchId?: string,
): Promise<ArsenalPayload | null> {
  const [{ loadPlayerOverview, ownPlayerIds }, { ownParticipantKeys }, { isImportedSource }] =
    await Promise.all([
      import("@/lib/playerData.functions"),
      import("@/lib/xray.functions"),
      import("@/lib/metrics/canonicalAggregate"),
    ]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const overview = await loadPlayerOverview(db as any, userId);
  const own = [...overview.matches].sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  const imported = own.filter((m) => isImportedSource(m.source));
  let demo = own.filter((m) => !isImportedSource(m.source));
  if (onlyMatchId) {
    demo = demo.filter((m) => m.matchId === onlyMatchId);
    if (!demo.length) return null; // not one of the caller's own demo matches (IDOR → null)
  }
  const capped = Math.max(0, demo.length - ARSENAL_MAX_MATCHES);
  demo = demo.slice(0, ARSENAL_MAX_MATCHES);
  const metas: ArsenalMatchMeta[] = demo.map((m) => ({
    matchId: m.matchId,
    map: m.map,
    playedAt: m.playedAt,
    roundsPlayed: m.roundsPlayed,
  }));
  if (!demo.length)
    return { metas, k: [], u: [], importedMatches: onlyMatchId ? 0 : imported.length, capped };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const playerIds = await ownPlayerIds(db as any, userId, "ARSENAL");
  if (!playerIds.length)
    return { metas, k: [], u: [], importedMatches: onlyMatchId ? 0 : imported.length, capped };
  const keys = await ownParticipantKeys(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    db as any,
    playerIds,
    metas.map((m) => m.matchId),
  );
  const pairs = [...keys].map(([m, k]) => ({ m, k }));
  if (!pairs.length)
    return { metas, k: [], u: [], importedMatches: onlyMatchId ? 0 : imported.length, capped };
  const [kills, usage] = await Promise.all([
    db.rpc("arsenal_kill_rows", { p_pairs: pairs }),
    db.rpc("arsenal_usage_rows", { p_pairs: pairs }),
  ]);
  if (kills.error) throw new Error(`ARSENAL_KILLS_FAILED:${kills.error.code ?? "unknown"}`);
  if (usage.error) throw new Error(`ARSENAL_USAGE_FAILED:${usage.error.code ?? "unknown"}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const k: K[] = ((kills.data ?? []) as any[]).map((r) => [
    String(r.match_id),
    num(r.round_number),
    num(r.tick),
    str(r.actor),
    str(r.victim),
    str(r.weapon),
    bool(r.headshot),
    num(r.distance),
    str(r.hitgroup),
    bool(r.wallbang),
    bool(r.noscope),
    bool(r.thru_smoke),
    bool(r.attacker_in_air),
    str(r.actor_side),
    str(r.victim_side),
    str(r.other_name),
    String(r.me),
  ]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const u: U[] = ((usage.data ?? []) as any[]).map((r) => [
    r.kind,
    String(r.match_id),
    num(r.round_number),
    str(r.side),
    str(r.weapon),
    str(r.shot_weapon),
    str(r.hitgroup),
    num(r.events) ?? 0,
    num(r.damage),
  ]);
  return { metas, k, u, importedMatches: onlyMatchId ? 0 : imported.length, capped };
}
