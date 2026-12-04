import { describe, expect, it } from "vitest";

import { layoutLabels, type LabelInput } from "@/lib/replay/labels";

const opts = { fontSize: 22, size: 1024 };
const box = (p: { lx: number; ly: number }, text: string) => {
  const w = Math.max(22 * 0.6 * text.length, 22 * 0.6 * 2);
  const h = 22 * 1.35;
  return { x0: p.lx - w / 2, x1: p.lx + w / 2, y0: p.ly - h / 2, y1: p.ly + h / 2 };
};
const overlap = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

describe("replay label layout", () => {
  it("never moves a marker and keeps an isolated label right above it", () => {
    const items: LabelInput[] = [{ id: "a", x: 500, y: 500, r: 12, text: "zabumba", priority: 0 }];
    const before = JSON.stringify(items);
    const [p] = layoutLabels(items, opts);
    expect(JSON.stringify(items)).toBe(before);
    expect(p!.lx).toBe(500);
    expect(p!.ly).toBeLessThan(500 - 12);
    expect(p!.leader).toBe(false);
  });

  it("separates the labels of players standing on top of each other", () => {
    const items: LabelInput[] = Array.from({ length: 5 }, (_, i) => ({
      id: `p${i}`,
      x: 400 + i * 4,
      y: 400 + (i % 2) * 3,
      r: 12,
      text: `player${i}`,
      priority: 0,
    }));
    const out = layoutLabels(items, opts);
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++)
        expect(overlap(box(out[i]!, items[i]!.text), box(out[j]!, items[j]!.text))).toBe(false);
    // Every player still has a label (none hidden).
    expect(out).toHaveLength(5);
  });

  it("gives the best spot to the focused player, then to the player himself", () => {
    const items: LabelInput[] = [
      { id: "other", x: 300, y: 300, r: 12, text: "other", priority: 0 },
      { id: "you", x: 302, y: 301, r: 12, text: "you", priority: 1 },
      { id: "focus", x: 301, y: 299, r: 18, text: "focus", priority: 2 },
    ];
    const out = Object.fromEntries(layoutLabels(items, opts).map((p) => [p.id, p]));
    expect(out["focus"]!.lx).toBe(301); // natural spot: straight above
    expect(out["focus"]!.ly).toBeLessThan(299);
  });

  it("stacked labels clear the real 28 px glyph box (production measurement)", () => {
    const items: LabelInput[] = [
      { id: "a", x: 600, y: 600, r: 12, text: "Aliado 4", priority: 0 },
      { id: "b", x: 610, y: 640, r: 12, text: "Adversário 1", priority: 0 },
      { id: "c", x: 590, y: 620, r: 12, text: "Aliado 2", priority: 0 },
    ];
    const out = layoutLabels(items, opts);
    const real = (p: { lx: number; ly: number }, text: string) => {
      const w = 22 * 0.6 * text.length;
      return { x0: p.lx - w / 2, x1: p.lx + w / 2, y0: p.ly - 14, y1: p.ly + 14 };
    };
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++)
        expect(overlap(real(out[i]!, items[i]!.text), real(out[j]!, items[j]!.text))).toBe(false);
  });

  it("stays inside the radar near its edges", () => {
    const [p] = layoutLabels(
      [{ id: "e", x: 2, y: 2, r: 12, text: "edge-player", priority: 0 }],
      opts,
    );
    const b = box(p!, "edge-player");
    expect(b.x0).toBeGreaterThanOrEqual(0);
    expect(b.y0).toBeGreaterThanOrEqual(0);
  });
});
