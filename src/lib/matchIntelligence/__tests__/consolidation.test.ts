import { describe, expect, it } from "vitest";

import {
  FIELD_CATALOG,
  consolidateField,
  consolidateMatch,
  evaluateDemoCoverage,
  type FieldSpec,
} from "../consolidation";

const spec = (key: string): FieldSpec => FIELD_CATALOG.find((f) => f.key === key)!;
const VALID = { validated: true, parserVersion: "R5.8.32" };
const NOT_VALID = { validated: false };

describe("field precedence (§5, §9.4)", () => {
  it("FACEIT 18 kills / demo 21 kills, validated demo → 21, FACEIT kept", () => {
    const r = consolidateField(
      spec("kills"),
      { values: { kills: 18 } },
      { values: { kills: 21 } },
      VALID,
    );
    expect(r).toMatchObject({
      final: 21,
      winner: "demo",
      reason: "demo_validated_measured",
      divergent: true,
    });
    expect(r.faceit).toEqual({ value: 18, state: "MEASURED" });
  });
  it("FACEIT 18 / demo 18 → 18, not divergent, never summed", () => {
    const r = consolidateField(
      spec("kills"),
      { values: { kills: 18 } },
      { values: { kills: 18 } },
      VALID,
    );
    expect(r.final).toBe(18);
    expect(r.divergent).toBe(false);
  });
  it("FACEIT 18 / demo did not measure kills → FACEIT value stays", () => {
    const r = consolidateField(
      spec("kills"),
      { values: { kills: 18 } },
      { values: { kills: null } },
      VALID,
    );
    expect(r).toMatchObject({ final: 18, winner: "faceit", reason: "demo_not_measured" });
    expect(r.demo.state).toBe("NOT_MEASURED");
  });
  it("FACEIT zero is a real value; a validated demo value still wins", () => {
    const r = consolidateField(
      spec("assists"),
      { values: { assists: 0 } },
      { values: { assists: 3 } },
      VALID,
    );
    expect(r.faceit.state).toBe("MEASURED");
    expect(r.final).toBe(3);
  });
  it("demo zero is a real value and wins over FACEIT", () => {
    const r = consolidateField(
      spec("deaths"),
      { values: { deaths: 2 } },
      { values: { deaths: 0 } },
      VALID,
    );
    expect(r).toMatchObject({ final: 0, winner: "demo", state: "MEASURED" });
  });
  it("FACEIT has the field / demo null → FACEIT, null never becomes 0", () => {
    const r = consolidateField(spec("adr"), { values: { adr: 81.4 } }, { values: {} }, VALID);
    expect(r.final).toBe(81.4);
    const none = consolidateField(
      spec("flash_assists"),
      { values: {} },
      { values: { flash_assists: null } },
      VALID,
    );
    expect(none.final).toBeNull();
    expect(none.state).toBe("NOT_MEASURED");
  });
  it("an unvalidated demo never overrides FACEIT", () => {
    const r = consolidateField(
      spec("kills"),
      { values: { kills: 18 } },
      { values: { kills: 25 } },
      NOT_VALID,
    );
    expect(r).toMatchObject({
      final: 18,
      winner: "faceit",
      reason: "demo_not_validated",
      divergent: true,
    });
  });
  it("an implausible demo value is INVALID and FACEIT stays", () => {
    const r = consolidateField(
      spec("hs_percent"),
      { values: { hs_percent: 44 } },
      { values: { hs_percent: 140 } },
      VALID,
    );
    expect(r.demo.state).toBe("INVALID");
    expect(r).toMatchObject({ final: 44, reason: "demo_invalid" });
    const frac = consolidateField(
      spec("kills"),
      { values: { kills: 10 } },
      { values: { kills: 10.5 } },
      VALID,
    );
    expect(frac.demo.state).toBe("INVALID");
  });
  it("partial extraction: a field flagged as failed is INVALID, not measured", () => {
    const r = consolidateField(
      spec("kast"),
      { values: { kast: 70 } },
      { values: { kast: 0 }, failed: ["kast"] },
      VALID,
    );
    expect(r.demo.state).toBe("INVALID");
    expect(r.final).toBe(70);
  });
  it("demo still processing → PENDING, FACEIT shown meanwhile", () => {
    const r = consolidateField(
      spec("kills"),
      { values: { kills: 18 } },
      { values: {}, pending: true },
      VALID,
    );
    expect(r).toMatchObject({ final: 18, reason: "demo_pending" });
    const only = consolidateField(
      spec("flash_assists"),
      { values: {} },
      { values: {}, pending: true },
      VALID,
    );
    expect(only.state).toBe("PENDING");
  });
  it("demo-only fields come only from a validated demo", () => {
    expect(
      consolidateField(spec("flash_assists"), null, { values: { flash_assists: 0 } }, VALID),
    ).toMatchObject({
      final: 0,
      winner: "demo",
      reason: "only_demo",
    });
    expect(
      consolidateField(spec("flash_assists"), null, { values: { flash_assists: 4 } }, NOT_VALID)
        .final,
    ).toBeNull();
  });
  it("competitive context: FACEIT is the authority", () => {
    const r = consolidateField(
      spec("faceit_match_id"),
      { values: { faceit_match_id: "1-abc" } },
      { values: {} },
      VALID,
    );
    expect(r).toMatchObject({ final: "1-abc", winner: "faceit", reason: "faceit_authority" });
  });
  it("re-processing after a parser fix is deterministic (same inputs → same output)", () => {
    const f = { values: { kills: 18, adr: 70 } };
    const d = { values: { kills: 21, adr: 74.2, flash_assists: 2 } };
    expect(consolidateMatch(f, d, VALID)).toEqual(consolidateMatch(f, d, VALID));
  });
  it("FACEIT rating is not consolidated (different formula)", () => {
    expect(FIELD_CATALOG.some((s) => s.key === "rating")).toBe(false);
  });
});

describe("demo coverage invite (§4.6–4.7)", () => {
  const faceitOnly = {
    kills: 18,
    deaths: 15,
    assists: 4,
    adr: 80,
    hs_percent: 40,
    kast: null,
    multi_kills: 1,
    rounds_played: 22,
  };
  it("A — FACEIT-only finished match: invite, listing what the demo adds", () => {
    const r = evaluateDemoCoverage({
      measured: faceitOnly,
      hasDemoSource: false,
      request: null,
      mapKnown: true,
      finished: true,
    });
    expect(r.case).toBe("incomplete");
    expect(r.invite).toBe(true);
    expect(r.gains).toEqual(
      expect.arrayContaining(["kast", "flash_assists", "round_events", "round_timeline"]),
    );
    // Measured zero is not a gap.
    expect(r.gains).not.toContain("kills");
  });
  it("B — everything a demo measures is already there: no invite", () => {
    const all = Object.fromEntries(FIELD_CATALOG.filter((f) => f.demo).map((f) => [f.key, 0]));
    const r = evaluateDemoCoverage({
      measured: all,
      hasDemoSource: false,
      request: null,
      mapKnown: true,
      finished: true,
    });
    expect(r).toMatchObject({ case: "complete", invite: false });
  });
  it("C — demo already in the match: no invite", () => {
    expect(
      evaluateDemoCoverage({
        measured: faceitOnly,
        hasDemoSource: true,
        request: { status: "attached" },
        mapKnown: true,
        finished: true,
      }),
    ).toMatchObject({ case: "demo_processed", invite: false });
  });
  it("D — demo in the pipeline: progress, no second invite", () => {
    expect(
      evaluateDemoCoverage({
        measured: faceitOnly,
        hasDemoSource: false,
        request: { status: "submitted" },
        mapKnown: true,
        finished: true,
      }),
    ).toMatchObject({ case: "demo_processing", invite: false });
  });
  it("E — refused demo: explain and allow a new attempt", () => {
    expect(
      evaluateDemoCoverage({
        measured: faceitOnly,
        hasDemoSource: false,
        request: { status: "rejected" },
        mapKnown: true,
        finished: true,
      }),
    ).toMatchObject({ case: "demo_failed", invite: true });
  });
  it("F — no map (series without per-map data) or unfinished: no invite", () => {
    expect(
      evaluateDemoCoverage({
        measured: faceitOnly,
        hasDemoSource: false,
        request: null,
        mapKnown: false,
        finished: true,
      }).invite,
    ).toBe(false);
    expect(
      evaluateDemoCoverage({
        measured: faceitOnly,
        hasDemoSource: false,
        request: null,
        mapKnown: true,
        finished: false,
      }).case,
    ).toBe("no_gain");
  });
});
