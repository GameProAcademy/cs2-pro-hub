import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { packSections, supportGridClasses } from "@/lib/academy/supportGrid";
import { TUTORIALS } from "@/lib/academy/registry";

// order of the areas on /support: start 1, matches 2, game 6, training 1, coach 1, import 1, team 14
const REAL = [1, 2, 6, 1, 1, 1, 14];

const rows = (counts: number[], cols: number) => {
  const p = packSections(counts, cols);
  const out: number[] = [];
  let acc = 0;
  for (const s of p) {
    acc += s.span;
    if (acc > cols) throw new Error("overflow");
    if (acc === cols) {
      out.push(acc);
      acc = 0;
    }
  }
  if (acc) out.push(acc);
  return out;
};

describe("Missão 3 · F7 — /support grid without horizontal gaps", () => {
  it("the real areas fill every desktop row (3 columns)", () => {
    expect(rows(REAL, 3).every((r) => r === 3)).toBe(true);
    const p = packSections(REAL, 3);
    expect(p[0]).toEqual({ span: 1, inner: 1 }); // Primeiros passos
    expect(p[1]).toEqual({ span: 2, inner: 2 }); // Partidas, same row
    expect(p[2]).toEqual({ span: 3, inner: 3 }); // Meu Jogo: 6 cards = 2 rows × 3
    expect(p.slice(3, 6).map((s) => s.span)).toEqual([1, 1, 1]);
  });
  it("every tablet row is full too (2 columns): a lone area stretches", () => {
    expect(rows(REAL, 2).every((r) => r === 2)).toBe(true);
    expect(packSections(REAL, 2)[0]).toEqual({ span: 2, inner: 1 });
  });
  it("any mix of areas leaves no gap and keeps the order", () => {
    for (const counts of [[1], [2, 2, 2], [1, 1], [5, 1, 2, 3], [1, 1, 1, 1, 1]])
      for (const c of [2, 3]) expect(rows(counts, c).every((r) => r === c)).toBe(true);
  });
  it("the registry still has these counts and Meu Jogo keeps its 6 cards in order", () => {
    const cats = [...new Set(TUTORIALS.filter((x) => x.enabled).map((x) => x.category))];
    const counts = cats.map((c) => TUTORIALS.filter((x) => x.enabled && x.category === c).length);
    expect(counts).toEqual(REAL);
    expect(TUTORIALS.filter((x) => x.category === "game").map((x) => x.id)).toEqual([
      "area-xray",
      "area-dna",
      "area-performance",
      "area-evolution",
      "area-maps",
      "area-arsenal",
    ]);
  });
  it("the page uses the packing and keeps the area titles", () => {
    const page = readFileSync("src/routes/_authenticated/support.tsx", "utf8");
    expect(page).toContain("supportGridClasses(");
    expect(page).toContain("acad.cat.${cat}");
    expect(supportGridClasses(REAL)[2]!.cards).toContain("xl:grid-cols-3");
  });
});
