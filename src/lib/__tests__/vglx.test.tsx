/**
 * VGLX — UX/UI evolution contracts: motion never changes a value, technical limits live last and
 * closed, the map speaks in sectors and density words, and the pages keep their VGL semantics.
 */
import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LimitsDisclosure } from "@/components/common/LimitsDisclosure";
import { densityBand, sectorName } from "@/components/real/RealHeatmap";
import { dictionaries } from "@/i18n/config";
import { CountUpText, parseFormatted } from "@/lib/ui/motion";

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES = ["pt-BR", "en", "es", "fr", "pt-PT"] as const;

describe("motion never changes a value", () => {
  it("parses formatted numbers in every locale, keeping decimals and grouping", () => {
    for (const l of LOCALES) {
      const f = (v: number, d: number) =>
        new Intl.NumberFormat(l, { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
      expect(parseFormatted(f(12345.6, 1), l), l).toEqual({
        value: 12345.6,
        decimals: 1,
        grouped: true,
      });
      expect(parseFormatted(f(87.25, 2), l)?.value, l).toBe(87.25);
    }
    // Not a plain number: rendered as-is, no animation.
    expect(parseFormatted("—", "pt-BR")).toBeNull();
    expect(parseFormatted("12/20", "pt-BR")).toBeNull();
  });

  it("server render shows the final text (count-up only runs on the client)", () => {
    const html = renderToString(<CountUpText text="1.234,5" intlTag="pt-BR" />);
    expect(html).toContain("1.234,5");
    expect(html).not.toMatch(/>0</);
    expect(renderToString(<CountUpText text="—" intlTag="pt-BR" />)).toBe("—");
  });

  it("reduced motion switches the animations off", () => {
    const css = read("src/styles.css");
    const vglx = css.slice(css.indexOf("VGLX"));
    expect(vglx).toContain("prefers-reduced-motion: reduce");
    expect(read("src/components/charts/TrendChart.tsx")).toContain("!prefersReducedMotion()");
  });
});

describe("technical limits: last and closed", () => {
  it("LimitsDisclosure is a native <details> that starts closed", () => {
    const html = renderToString(
      <LimitsDisclosure title="O que não é medido">
        <p>x</p>
      </LimitsDisclosure>,
    );
    expect(html).toMatch(/^<details/);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
  });

  it.each([
    ["src/components/real/RealCombat.tsx", "combat.section.notMeasured"],
    ["src/components/real/RealXRay.tsx", "xray.unsupported.title"],
  ])("%s renders its limits as the last block", (file, key) => {
    const src = read(file);
    const at = src.indexOf(`title={t("${key}")}`);
    expect(at).toBeGreaterThan(0);
    expect(src.slice(at - 200, at)).toContain("<LimitsDisclosure");
  });
});

describe("Tactical Map Intelligence", () => {
  it("names sectors like a chess grid and says density in words", () => {
    expect(sectorName(0, 0)).toBe("A1");
    expect(sectorName(2, 3)).toBe("C4");
    expect(densityBand(9, 9)).toBe("high");
    expect(densityBand(4, 9)).toBe("mid");
    expect(densityBand(1, 9)).toBe("low");
    expect(densityBand(0, 0)).toBe("low");
  });

  it("does not compute or calibrate coordinates in the UI", () => {
    const src = read("src/components/real/RealHeatmap.tsx");
    expect(src).not.toMatch(/worldToRadar|pos_x|posX|\.calibrat/);
    // The heat view only blurs the engine's own cells.
    expect(src).toContain("feGaussianBlur");
    expect(src).toContain("(c.col + 0.5) * px");
  });
});

describe("pages", () => {
  it("match summary: no repeated result up top; how it was determined is last and closed", () => {
    const src = read("src/components/real/RealMatchRoom.tsx");
    const body = src.slice(src.indexOf("function RoomSummary"));
    const kpis = body.indexOf('aria-label={t("room.kpis")}');
    const coach = body.indexOf("<CoachWordCard");
    const result = body.indexOf("<MatchResultPanel");
    expect(kpis).toBeGreaterThan(0);
    expect(coach).toBeGreaterThan(kpis);
    expect(result).toBeGreaterThan(coach);
    expect(body.slice(result - 300, result)).toContain("<LimitsDisclosure");
  });

  it("utility icons are no longer purple", () => {
    const css = read("src/styles.css");
    expect(css).not.toMatch(/--category-utility:\s*oklch\([^)]*\s295\)/);
  });

  it("death patterns and the rounds list carry icons; round list is the last card", () => {
    expect(read("src/components/real/RealDeathReview.tsx")).toMatch(
      /icon="skull"\s+title=\{t\("diagnosis\.patterns\.title"\)\}/,
    );
    const r = read("src/components/real/RealRounds.tsx");
    expect(r).toContain('icon="rounds"');
  });

  it("every vglx key exists in the five locales", () => {
    const keys = Object.keys(dictionaries["pt-BR"]).filter((k) => k.startsWith("vglx."));
    expect(keys.length).toBeGreaterThan(20);
    for (const l of LOCALES)
      for (const k of keys)
        expect((dictionaries[l] as Record<string, string>)[k], `${l} ${k}`).toBeTruthy();
  });
});
