/** VGL 5.4 — owner's adjustments of 29/11/2026 (04:14). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

describe("VGL 5.4", () => {
  it("catalog weeks: one per row, and no JS comment rendered as text", () => {
    const r = read("src/components/training/RealTrainingPlan.tsx");
    expect(r).toContain('<ol className="space-y-4">');
    // A `//` line directly inside JSX children renders as text.
    expect(r).not.toMatch(/<\/p>\n\s*\/\/ /);
  });

  it("sidebar sub-item: no background when selected (hover kept)", () => {
    const a = read("src/components/layout/AppShell.tsx");
    expect(a).toContain('"font-semibold text-foreground before:absolute before:-left-[9px]');
    expect(a).toContain("hover:bg-sidebar-accent/60");
  });

  it("DNA, Performance and Raio-X: the Palavra do Treinador after the main card", () => {
    const d = read("src/components/real/RealDna.tsx");
    expect(d.indexOf("data-dna-radar-hero")).toBeLessThan(d.indexOf("{afterRadar}"));
    const p = read("src/routes/_authenticated/performance.tsx");
    expect(p.indexOf("<ProScoreContext />")).toBeLessThan(
      p.indexOf('<CoachWordCard section="performance" />'),
    );
    const x = read("src/components/real/RealXRay.tsx");
    const body = x.slice(x.indexOf("export function XRayBody"));
    expect(body.indexOf("<BriefingRail")).toBeLessThan(body.indexOf("{afterRail}"));
    expect(body.indexOf("{afterRail}")).toBeLessThan(body.indexOf('t("xray.sample")'));
  });

  it("radar assemble starts 0.6 s later and runs slower", () => {
    const css = read("src/styles.css");
    expect(css).toContain("animation-delay: calc(0.6s + var(--i) * 135ms);");
    expect(css).toContain("animation: dna-ra-grow 1.05s");
  });
});
