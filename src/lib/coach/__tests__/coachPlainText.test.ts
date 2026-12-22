/** Lines written by Claude Haiku 5.5 in production on 2026-12-22 (test account). */
import { describe, expect, it } from "vitest";

import type { CoachFacts } from "@/lib/coach/coachContext";
import { plainCoachText } from "@/lib/coach/coachPlainText";
import { NOTICE } from "@/lib/coach/coachReplyGuard";

const FACTS = {
  deathPatterns: {},
  matchResults: { reconstructed: 3 },
  matches: [{ openingDeaths: 3 }],
} as unknown as CoachFacts;
const pt = (s: string) => plainCoachText(s, FACTS, "pt-BR");

describe("coach reply without data paths", () => {
  it.each([
    [
      "- Abates / mortes: **12 / 16**, K/D da partida **0,75** (matches[0].killDeathRatio).",
      "- Abates / mortes: **12 / 16**, K/D da partida **0,75**.",
    ],
    [
      "- ADR: 64,5 (matches[0].adr). KAST: 59,1% (matches[0].kastPercent).",
      "- ADR: 64,5. KAST: 59,1%.",
    ],
    [
      "- 3 mortes de abertura (matches[0].openingKills, matches[0].openingDeaths).",
      "- 3 mortes de abertura.",
    ],
    [
      "3 de 3 foram reconstruídas (matchResults.reconstructed de matchResults.matches).",
      "3 de 3 foram reconstruídas.",
    ],
    ["11 em 58 mortes avaliadas (deathPatterns).", "11 em 58 mortes avaliadas."],
    ["Duelos está em 32 / 100 (Player DNA, shown).", "Duelos está em 32 / 100 (Player DNA)."],
    ["com 28 duelos resolvidos (—).", "com 28 duelos resolvidos."],
    [
      "- **Dados:** matches[0].openingDeaths = 3 (de_dust2, 1 partida).",
      "- **Dados:** 3 (Dust II, 1 partida).",
    ],
    ["- mapRanking.maps: de_mirage tem 2 partidas.", "- Mirage tem 2 partidas."],
    ["Isso aparece em latestMatchRounds.me.openingDeaths.", "Isso aparece em seus dados."],
  ])("%s", (input, output) => {
    expect(pt(input)).toBe(output);
  });

  it("keeps ordinary text, numbers, dashes and links", () => {
    for (const s of [
      "**Dados**\n- K/D: 0,87 (20 / 23), ADR 72,5 (3 partidas).\n\n**Recomendação**\n- Treine 15 minutos — todo dia.",
      "Veja [a aula](https://hub.gamepro.academy/courses/x.y/lessons/matches.adr/).",
      "| Mapa | ADR |\n|---|---|\n| Mirage | 75,5 |",
    ])
      expect(pt(s)).toBe(s);
  });

  it("drops the source notice once no — is left, and keeps the other notices", () => {
    const n = NOTICE["pt-BR"];
    expect(pt(`28 duelos (—).\n\n_${n.sources}_`)).toBe("28 duelos.");
    expect(pt(`28 duelos (—).\n\n_${n.stats} ${n.sources}_`)).toBe(`28 duelos.\n\n_${n.stats}_`);
    expect(pt(`Vem de —.\n\n_${n.sources}_`)).toContain(n.sources);
  });

  it("uses the reply's language", () => {
    expect(plainCoachText("See matches[0].adr for it.", FACTS, "en")).toBe("See your data for it.");
  });
});
