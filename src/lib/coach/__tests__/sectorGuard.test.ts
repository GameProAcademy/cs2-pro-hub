/**
 * VGL 7.0.1 — deterministic sector guard (rule 35), from the production Q&A of 2026-12-03:
 * "Você costuma eliminar mais em Q19 e P13, áreas próximas ao mid e à A-site." was a sector
 * translated into callouts — removed; the data lines listing the same sectors stay.
 */
import { describe, expect, it } from "vitest";

import type { CoachFacts } from "@/lib/coach/coachContext";
import { guardCoachReply, guardTag } from "@/lib/coach/coachReplyGuard";

const layer = (sectors: string[]) => ({
  topSectors: sectors.map((sector, i) => ({ sector, events: 4 - i, ct: 0, t: 0 })),
});
const facts = {
  observations: [],
  sides: {
    ct: { rating: { metric: "ctRating", source: "x" } },
    t: { rating: { metric: "tRating", source: "x" } },
  },
  tactical: {
    mapFocus: {
      map: "de_nuke",
      rank: null,
      kills: layer(["Q19", "P13"]),
      deaths: layer(["P19", "Q17"]),
    },
    matchFocus: null,
    roundFocus: null,
    momentFocus: null,
  },
} as unknown as CoachFacts;

const reply = [
  "Dados",
  "Top-sectors de kills: Q19 (4), P13 (3).",
  "Interpretação",
  "Você costuma eliminar mais em Q19 e P13, áreas próximas ao mid e à A-site.",
  "As mortes mais frequentes ocorrem em P19 e Q17, pontos de exposição ao mid e à B-site.",
  "Você domina Q19.",
  "Q19 concentra mais eliminações que os outros setores nestas 3 partidas.",
  "Recomendação",
  "Pratique entradas no bomb A com flash.",
].join("\n");

describe("sector → callout / quality guard", () => {
  it("removes only sentences that give a sector a place name or a quality", () => {
    const out = guardCoachReply(reply, facts, "pt-BR");
    expect(out.text).toContain("Top-sectors de kills: Q19 (4), P13 (3).");
    expect(out.text).toContain("Q19 concentra mais eliminações");
    // General CS advice without a sector stays (rule 7).
    expect(out.text).toContain("Pratique entradas no bomb A com flash.");
    expect(out.text).not.toContain("A-site");
    expect(out.text).not.toContain("B-site");
    expect(out.text).not.toContain("domina");
    expect(out.removed.positions).toBe(3);
    expect(out.text).toContain("os setores dizem apenas onde os eventos aconteceram");
    expect(guardTag(out.removed)).toMatch(/\.p3$/);
  });

  it("does nothing without tactical sectors (older replies and tags unchanged)", () => {
    const out = guardCoachReply(reply, { ...facts, tactical: null } as CoachFacts, "pt-BR");
    expect(out.removed.positions ?? 0).toBe(0);
    expect(guardTag(out.removed)).not.toContain(".p");
  });

  it("map levels are not callouts", () => {
    const out = guardCoachReply(
      "Interpretação\nQ19 fica no nível superior (upper) do radar; P13 no lower.",
      facts,
      "pt-BR",
    );
    expect(out.removed.positions ?? 0).toBe(0);
  });
});
