/** cs2.match-result.v1 — wiring into the overview, the read layer, the screens and 5 languages. */
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MatchResultPanel, ResultWithOrigin } from "@/components/matchResult/MatchResultUi";
import { I18nProvider } from "@/i18n";
import { dictionaries, type Locale } from "@/i18n/config";
import { parseResultRounds, resultInputsFromRows } from "@/lib/matchResult/inputs";
import {
  buildOverview,
  type MatchResultRoundsInput,
  type OverviewJobRow,
  type OverviewMatchRow,
  type OverviewMetricRow,
} from "@/lib/playerOverview";

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];

const A = ["76561198000000001", "76561198000000002"];
const B = ["76561198000000003", "76561198000000004"];
/** Rows exactly as `match_result_inputs` returns them: A starts CT, switch after 12. */
function rpcRounds(winners: string, evidence = true) {
  return [...winners].map((w, i) => {
    const n = i + 1;
    const a = n <= 12 ? "CT" : "T";
    const b = a === "CT" ? "T" : "CT";
    const win = w === "a" ? a : w === "b" ? b : null;
    const s: Record<string, string> = {};
    for (const k of A) s[k] = a;
    for (const k of B) s[k] = b;
    return {
      n,
      w: win,
      m: evidence
        ? {
            winnerEvidence: {
              version: "round-winner-evidence-v1",
              status: win ? "confirmed" : "absent",
              method: win ? "game_state" : null,
              sources: { roundEndEvent: null, gameState: win },
            },
          }
        : null,
      r: "unknown",
      s,
    };
  });
}

const integrity = (validRounds: number, endedBy: "NORMAL" | "SURRENDER" = "NORMAL") => ({
  contract: "cs2.match-integrity.v1",
  status: endedBy === "NORMAL" ? "MATCH_COMPLETED" : "MATCH_SURRENDER_COMPLETED",
  eligible: true,
  endedBy,
  validRounds,
});
const job = (matchId: string, extra: Partial<OverviewJobRow> = {}): OverviewJobRow =>
  ({
    id: `j-${matchId}`,
    upload_id: `u-${matchId}`,
    status: "processed",
    queued_at: "2026-11-01T00:00:00Z",
    finished_at: null,
    error_code: null,
    attachment_state: "attached",
    attachment_confirmation_status: "user_confirmed",
    match_id: matchId,
    admission_verdict: "LIMITED",
    admission_limitations: ["L04-MATCH-RESULT-UNRESOLVED"],
    ...extra,
  }) as OverviewJobRow;
const matchRow = (id: string, extra: Partial<OverviewMatchRow> = {}): OverviewMatchRow => ({
  id,
  map: "de_mirage",
  played_at: "2026-11-01T20:00:00Z",
  match_date: null,
  created_at: "2026-11-01T21:00:00Z",
  result: null,
  score_player: null,
  score_opponent: null,
  data_source: "demo",
  ...extra,
});
const metric = (matchId: string): OverviewMetricRow =>
  ({
    match_id: matchId,
    kills: 20,
    deaths: 15,
    assists: 3,
    adr: "80",
    kast: "70",
    hs_percent: "40",
    rating: "1.1",
    rounds_played: 22,
  }) as OverviewMetricRow;

function build(
  rows: Array<{
    id: string;
    winners: string | null;
    integrity?: unknown;
    match?: Partial<OverviewMatchRow>;
    keys?: string[];
  }>,
  withInputs = true,
) {
  const inputs = resultInputsFromRows(
    rows.map((r) => ({
      match_id: r.id,
      own_keys: r.keys ?? [A[0] as string],
      rounds: r.winners === null ? null : rpcRounds(r.winners),
    })),
  );
  return buildOverview({
    jobs: rows.map((r) =>
      job(
        r.id,
        r.integrity === undefined
          ? {}
          : ({ match_integrity: r.integrity } as Partial<OverviewJobRow>),
      ),
    ),
    fileNames: new Map(),
    metrics: rows.map((r) => metric(r.id)),
    matches: rows.map((r) => matchRow(r.id, r.match)),
    now: new Date("2026-11-29T00:00:00Z"),
    resultInputs: withInputs ? inputs : null,
  });
}

const win139 = "b".repeat(9) + "a".repeat(13);

describe("overview integration", () => {
  it("an L04 match officially ended gets a DERIVED result (never shown as official)", () => {
    const o = build([{ id: "m1", winners: win139, integrity: integrity(22) }]);
    const m = o.matches[0]!;
    expect(m).toMatchObject({
      result: "win",
      resultStatus: "DERIVED",
      scorePlayer: 13,
      scoreOpponent: 9,
    });
    expect(m.matchResult).toMatchObject({
      source: "ROUND_DERIVED",
      version: "cs2.match-result.v1",
    });
    expect(o.aggregates).toMatchObject({
      wins: 1,
      decided: 1,
      resultDerived: 1,
      resultUnresolved: 0,
    });
  });

  it("a legacy match without an integrity decision is INCOMPLETE and outside the win rate", () => {
    const o = build([{ id: "m2", winners: win139 }]);
    expect(o.matches[0]).toMatchObject({
      result: null,
      resultStatus: "INCOMPLETE",
      scorePlayer: null,
    });
    expect(o.aggregates).toMatchObject({ wins: 0, decided: 0, resultUnresolved: 1 });
  });

  it("win rate counts only decided matches (wins / (wins+losses)); draws and unknowns apart", () => {
    const o = build([
      { id: "w", winners: win139, integrity: integrity(22) },
      { id: "l", winners: "a".repeat(9) + "b".repeat(13), integrity: integrity(22) },
      { id: "d", winners: "ab".repeat(12), integrity: integrity(24) },
      { id: "i", winners: win139 },
      { id: "u", winners: null },
    ]);
    expect(o.aggregates).toMatchObject({
      wins: 1,
      decided: 2,
      resultDerived: 3,
      resultUnresolved: 2,
    });
    expect(o.matches.find((m) => m.matchId === "d")?.result).toBe("draw");
  });

  it("an official result is kept and labelled official; a disagreement becomes CONFLICT", () => {
    const ok = build([
      {
        id: "f",
        winners: win139,
        integrity: integrity(22),
        match: { result: "win", score_player: 13, score_opponent: 9, data_source: "faceit" },
      },
    ]).matches[0]!;
    expect(ok).toMatchObject({ result: "win", resultStatus: "KNOWN" });
    expect(ok.matchResult?.source).toBe("OFFICIAL_SOURCE");
    const bad = build([
      {
        id: "g",
        winners: win139,
        integrity: integrity(22),
        match: { result: "loss", score_player: 9, score_opponent: 13, data_source: "faceit" },
      },
    ]).matches[0]!;
    expect(bad).toMatchObject({ result: null, resultStatus: "CONFLICT" });
  });

  it("FACEIT without demo rounds: the official result, no duplicate, no invented rounds", () => {
    const m = build([
      {
        id: "x",
        winners: null,
        match: { result: "loss", score_player: 11, score_opponent: 13, data_source: "faceit" },
      },
    ]).matches;
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ result: "loss", resultStatus: "KNOWN", scorePlayer: 11 });
    expect(m[0]?.matchResult?.tally).toBeNull();
  });

  it("without the read layer (failed RPC) the stored result is used exactly as before", () => {
    const m = build([{ id: "m", winners: win139, integrity: integrity(22) }], false).matches[0]!;
    expect(m).toMatchObject({
      result: null,
      resultStatus: "UNRESOLVED_BY_DEMO",
      matchResult: null,
    });
  });

  it("the overview never carries participant keys (privacy)", () => {
    const o = build([{ id: "m1", winners: win139, integrity: integrity(22) }]);
    const json = JSON.stringify(o);
    for (const k of [...A, ...B]) expect(json).not.toContain(k);
  });

  it("per-player metrics are untouched by the result (K/D, ADR, KAST, HS%, rating)", () => {
    const withR = build([{ id: "m1", winners: win139, integrity: integrity(22) }]).matches[0]!;
    const without = build([{ id: "m1", winners: win139, integrity: integrity(22) }], false)
      .matches[0]!;
    for (const k of [
      "kills",
      "deaths",
      "adr",
      "kast",
      "hsPercent",
      "rating",
      "roundsPlayed",
    ] as const)
      expect(withR[k]).toEqual(without[k]);
  });
});

describe("read-layer parsing (round-winner-evidence-v1 is respected)", () => {
  it("a conflicting / absent evidence is no winner; a legacy row keeps its recorded winner", () => {
    const r = parseResultRounds([
      {
        n: 1,
        w: "CT",
        m: {
          winnerEvidence: {
            version: "round-winner-evidence-v1",
            status: "conflicting",
            method: "both",
            sources: { roundEndEvent: "CT", gameState: "T" },
          },
        },
        r: null,
        s: { k: "CT" },
      },
      { n: 2, w: "T", m: null, r: null, s: { k: "T", bad: "X" } },
    ])!;
    expect(r[0]).toMatchObject({ winnerSide: null, evidenced: false });
    expect(r[1]).toMatchObject({ winnerSide: "T", evidenced: false, sides: { k: "T" } });
    expect(parseResultRounds(null)).toBeNull();
  });

  it("MatchResultRoundsInput is the shape the overview consumes", () => {
    const map: Map<string, MatchResultRoundsInput> = resultInputsFromRows([
      { match_id: "m", own_keys: null, rounds: [] },
    ]);
    expect(map.get("m")).toEqual({ ownKeys: [], rounds: [] });
  });
});

describe("migration 20261129160000 (read only, owner scoped)", () => {
  const sql = read("supabase/migrations/20261129160000_match_result_inputs.sql");
  it("is SECURITY INVOKER, capped, revoked from anon and writes nothing", () => {
    expect(sql).toMatch(/SECURITY INVOKER/);
    expect(sql).not.toMatch(/SECURITY DEFINER/);
    expect(sql).toMatch(/LIMIT 200/);
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.match_result_inputs\(uuid\[\], uuid\[\]\) FROM PUBLIC, anon/,
    );
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE TABLE|ALTER TABLE|DROP)\b/i);
  });
  it("the loader falls back to stored results when the function is missing", () => {
    const src = read("src/lib/playerData.functions.ts");
    expect(src).toContain('rpc("match_result_inputs"');
    expect(src).toMatch(/if \(error \|\| !Array\.isArray\(data\)\) return null;/);
  });
});

describe("screens and languages", () => {
  const derived = build([{ id: "m1", winners: win139, integrity: integrity(22) }]).matches[0]!;
  const legacy = build([{ id: "m2", winners: win139 }]).matches[0]!;

  it("every mr.* key exists, non-empty, in the 5 languages", () => {
    const keys = Object.keys(dictionaries["pt-BR"]).filter((k) => k.startsWith("mr."));
    expect(keys.length).toBeGreaterThan(40);
    for (const l of LOCALES)
      for (const k of keys)
        expect((dictionaries[l] as Record<string, string>)[k], `${l}:${k}`).toBeTruthy();
  });

  for (const l of LOCALES)
    it(`renders the reconstructed origin and the panel in ${l}`, () => {
      const d = dictionaries[l] as Record<string, string>;
      const html = renderToString(
        <I18nProvider initialLocale={l}>
          <ResultWithOrigin m={derived} />
          <MatchResultPanel m={derived} />
          <MatchResultPanel m={legacy} />
        </I18nProvider>,
      );
      expect(html).toContain('data-result-origin="ROUND_DERIVED"');
      expect(html).toContain(d["mr.origin.derived"]!.replace(/'/g, "&#x27;"));
      expect(html).toContain('data-match-result="WIN"');
      expect(html).toContain('data-match-result="INCOMPLETE"');
      expect(html).toContain('data-result-pending="INCOMPLETE"');
      // Never says "official" for a reconstructed result.
      const derivedPanel = html.slice(
        html.indexOf('data-match-result="WIN"'),
        html.indexOf('data-match-result="INCOMPLETE"'),
      );
      expect(derivedPanel).not.toContain(d["mr.origin.official.demoTip"]);
      expect(derivedPanel).not.toContain('data-result-origin="DEMO_OFFICIAL"');
    });

  it("history, room and match cards use the shared origin/pending components", () => {
    expect(read("src/components/real/RealData.tsx")).toContain("<ResultPendingTag m={row} />");
    expect(read("src/components/real/RealMatchRoom.tsx")).toContain("<MatchResultPanel m={m} />");
    expect(read("src/components/cs2/MatchVisuals.tsx")).toContain(
      "<ResultOriginTag m={m} compact />",
    );
  });
});

describe("AI Coach keeps stored results only (no prompt change)", () => {
  it("withStoredResultsOnly removes reconstructed results and recomputes the aggregates", async () => {
    const { withStoredResultsOnly } = await import("@/lib/playerOverview");
    const o = build([
      { id: "d", winners: win139, integrity: integrity(22) },
      {
        id: "f",
        winners: null,
        match: { result: "win", score_player: 13, score_opponent: 5, data_source: "faceit" },
      },
    ]);
    expect(o.aggregates).toMatchObject({ wins: 2, decided: 2 });
    const c = withStoredResultsOnly(o);
    expect(c.matches.find((m) => m.matchId === "d")).toMatchObject({
      result: null,
      scorePlayer: null,
      resultStatus: "UNRESOLVED_BY_DEMO",
      matchResult: null,
    });
    expect(c.matches.find((m) => m.matchId === "f")).toMatchObject({ result: "win" });
    expect(c.aggregates).toMatchObject({ wins: 1, decided: 1 });
    expect(read("src/lib/coach.functions.ts")).toContain(
      "loadPlayerOverview(db, context.userId).then(withStoredResultsOnly)",
    );
  });
});

describe("result labels exist for every template (regression: raw key in the room header)", () => {
  it("every `<prefix>.${…result}` key template resolves for win/loss/draw in 5 languages", () => {
    const out = execSync(
      "grep -rhoE '`[a-zA-Z0-9.]+\\.\\$\\{[a-zA-Z.]*result\\}`' src --include=*.tsx | sort -u",
    ).toString();
    const prefixes = [...out.matchAll(/`([a-zA-Z0-9.]+)\.\$\{/g)].map((m) => m[1] as string);
    expect(prefixes).toContain("matches.result");
    expect(prefixes).not.toContain("real.result");
    for (const p of prefixes)
      for (const l of LOCALES)
        for (const r of ["win", "loss", "draw"])
          expect(
            (dictionaries[l] as Record<string, string>)[`${p}.${r}`],
            `${l}:${p}.${r}`,
          ).toBeTruthy();
  });

  it("the public form marks reconstructed results (dashed outline + sr text + note)", async () => {
    const { buildPublicProfile } = await import("@/lib/publicProfile/publicProfile");
    const { buildProScore } = await import("@/lib/proScore");
    const { asRealPlayerDna, buildPlayerDnaV3 } = await import("@/lib/playerDnaV3");
    const o = build([{ id: "m1", winners: win139, integrity: integrity(22) }]);
    const src = read("src/components/publicProfile/PublicProfileView.tsx");
    expect(src).toContain('data-form-derived={m.resultDerived ? "" : undefined}');
    expect(src).toContain('t("mr.pub.derivedNote")');
    const p = buildPublicProfile({
      identity: {
        publicId: "AAAAA-AAAAA",
        nickname: "x",
        country: null,
        platform: null,
        role: null,
        team: null,
        avatarUrl: null,
      },
      matches: o.matches,
      score: buildProScore([]),
      dna: asRealPlayerDna(buildPlayerDnaV3([])),
    } as unknown as Parameters<typeof buildPublicProfile>[0]);
    expect(p.recent[0]).toMatchObject({ result: "win", resultDerived: true });
  });
});
