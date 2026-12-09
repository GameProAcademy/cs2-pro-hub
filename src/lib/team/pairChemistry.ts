/**
 * CS2 PRO TIMES — `cs2.team-pair-chemistry.v1`. Pure. What two team members do FOR EACH OTHER,
 * counted only from canonical events of the team's own matches (`round_events` kill/flash +
 * `round_players.side`). Nothing is estimated: a pair below the sample threshold gets no rates,
 * only "insufficient sample" with the sample it has.
 *
 *  - trade: an enemy kills member X and member Y kills that same enemy within TRADE_WINDOW_S;
 *  - flash assist: member X blinds an enemy (>= MIN_BLIND_S) and member Y kills that enemy within
 *    FLASH_ASSIST_WINDOW_S of the flash;
 *  - kill assist: a kill by X credited with an assist by Y (or the reverse);
 *  - team flash: X blinds Y (>= MIN_BLIND_S) — a cost, shown as such.
 * Rates are per 100 rounds the pair played together on the same side. Association, not cause.
 */
export const PAIR_CHEMISTRY_VERSION = "cs2.team-pair-chemistry.v1";
export const TRADE_WINDOW_S = 5;
export const FLASH_ASSIST_WINDOW_S = 3;
export const MIN_BLIND_S = 1;
export const MIN_SHARED_ROUNDS = 60;
export const MIN_SHARED_MATCHES = 3;

export type Side = "ct" | "t";

/** One canonical event; actor/victim/assister are opaque participant tokens of that match. */
export interface ChemEvent {
  round: number;
  t: number;
  type: "kill" | "flash";
  actor: string | null;
  victim: string | null;
  assister?: string | null;
  /** flash only: blind duration in seconds */
  duration?: number | null;
}

export interface ChemMatch {
  /** participant token -> team member id (only recognized members of the team) */
  members: Record<string, string>;
  /** side of a participant token in a round; null when unknown (the event is then skipped) */
  side: (round: number, token: string) => Side | null;
  /** every round of the match (from the canonical rounds, not only rounds with events) */
  rounds: number[];
  events: ChemEvent[];
}

export interface PairChemistry {
  a: string;
  b: string;
  matches: number;
  sharedRounds: number;
  status: "ok" | "insufficient_sample";
  /** totals (both directions) — present only when status is "ok" */
  trades: number | null;
  flashAssists: number | null;
  killAssists: number | null;
  teamFlashes: number | null;
  /** per 100 shared rounds — present only when status is "ok" */
  per100: {
    trades: number;
    flashAssists: number;
    killAssists: number;
    teamFlashes: number;
  } | null;
}

const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const r1 = (n: number) => Math.round(n * 10) / 10;

interface Acc {
  a: string;
  b: string;
  matches: number;
  sharedRounds: number;
  trades: number;
  flashAssists: number;
  killAssists: number;
  teamFlashes: number;
}

export function pairChemistry(matches: ChemMatch[]): PairChemistry[] {
  const acc = new Map<string, Acc>();
  const get = (x: string, y: string) => {
    const k = key(x, y);
    let e = acc.get(k);
    if (!e) {
      const [a, b] = x < y ? [x, y] : [y, x];
      e = {
        a,
        b,
        matches: 0,
        sharedRounds: 0,
        trades: 0,
        flashAssists: 0,
        killAssists: 0,
        teamFlashes: 0,
      };
      acc.set(k, e);
    }
    return e;
  };

  for (const m of matches) {
    const tokens = Object.keys(m.members);
    const rounds = [...new Set(m.rounds)];
    // rounds each pair played together on the same side (side known for both)
    const seen = new Set<string>();
    for (const r of rounds) {
      for (let i = 0; i < tokens.length; i++)
        for (let j = i + 1; j < tokens.length; j++) {
          const ti = tokens[i] as string;
          const tj = tokens[j] as string;
          const si = m.side(r, ti);
          if (!si || si !== m.side(r, tj)) continue;
          const mi = m.members[ti] as string;
          const mj = m.members[tj] as string;
          if (mi === mj) continue;
          const e = get(mi, mj);
          e.sharedRounds += 1;
          seen.add(key(mi, mj));
        }
    }
    for (const k of seen) (acc.get(k) as Acc).matches += 1;

    const member = (tok: string | null | undefined) => (tok ? (m.members[tok] ?? null) : null);
    const enemyOf = (r: number, mineTok: string, other: string | null | undefined) => {
      if (!other) return false;
      const a = m.side(r, mineTok);
      const b = m.side(r, other);
      return Boolean(a && b && a !== b);
    };
    const kills = m.events.filter((e) => e.type === "kill" && e.actor && e.victim);
    const flashes = m.events.filter(
      (e) => e.type === "flash" && e.actor && e.victim && (e.duration ?? 0) >= MIN_BLIND_S,
    );

    for (const k of kills) {
      const killer = member(k.actor);
      const helper = member(k.assister);
      // kill assist between two members on the same side
      if (
        killer &&
        helper &&
        killer !== helper &&
        m.side(k.round, k.actor as string) === m.side(k.round, k.assister as string)
      )
        get(killer, helper).killAssists += 1;
      // trade: enemy E killed member X; member Y kills E within the window
      const fallen = member(k.victim);
      if (fallen && k.actor && enemyOf(k.round, k.victim as string, k.actor)) {
        const refrag = kills.find(
          (n) =>
            n.round === k.round &&
            n.victim === k.actor &&
            n.t >= k.t &&
            n.t - k.t <= TRADE_WINDOW_S &&
            member(n.actor) !== null &&
            member(n.actor) !== fallen,
        );
        if (refrag) get(fallen, member(refrag.actor) as string).trades += 1;
      }
    }

    for (const f of flashes) {
      const thrower = member(f.actor);
      if (!thrower) continue;
      const blinded = member(f.victim);
      // team flash: a member blinds another member on his side
      if (
        blinded &&
        blinded !== thrower &&
        m.side(f.round, f.actor as string) === m.side(f.round, f.victim as string)
      ) {
        get(thrower, blinded).teamFlashes += 1;
        continue;
      }
      // flash assist: an enemy blinded by X is killed by member Y shortly after
      if (!enemyOf(f.round, f.actor as string, f.victim)) continue;
      const kill = kills.find(
        (n) =>
          n.round === f.round &&
          n.victim === f.victim &&
          n.t >= f.t &&
          n.t - f.t <= FLASH_ASSIST_WINDOW_S &&
          member(n.actor) !== null &&
          member(n.actor) !== thrower,
      );
      if (kill) get(thrower, member(kill.actor) as string).flashAssists += 1;
    }
  }

  return [...acc.values()]
    .map((e): PairChemistry => {
      const ok = e.sharedRounds >= MIN_SHARED_ROUNDS && e.matches >= MIN_SHARED_MATCHES;
      const rate = (n: number) => r1((n * 100) / e.sharedRounds);
      return {
        a: e.a,
        b: e.b,
        matches: e.matches,
        sharedRounds: e.sharedRounds,
        status: ok ? "ok" : "insufficient_sample",
        trades: ok ? e.trades : null,
        flashAssists: ok ? e.flashAssists : null,
        killAssists: ok ? e.killAssists : null,
        teamFlashes: ok ? e.teamFlashes : null,
        per100: ok
          ? {
              trades: rate(e.trades),
              flashAssists: rate(e.flashAssists),
              killAssists: rate(e.killAssists),
              teamFlashes: rate(e.teamFlashes),
            }
          : null,
      };
    })
    .sort((x, y) => y.sharedRounds - x.sharedRounds);
}
