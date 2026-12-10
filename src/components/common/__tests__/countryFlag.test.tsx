/**
 * Country flags render as local SVG files, never as regional-indicator emoji (which Windows
 * shows as two letters). Every country the app can store, and every language flag, has an asset.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CountryFlag, flagAssetCode, flagAssetUrl } from "@/components/common/CountryFlag";
import { FLAG_CODES } from "@/components/common/countryFlagCodes";
import { LOCALE_OPTIONS } from "@/i18n/config";
import { COUNTRY_CODES } from "@/lib/profile/taxonomy";
import { languageOption } from "@/lib/team/teamRegions";

const FLAGS_DIR = join(process.cwd(), "public/flags");
const REGIONAL_INDICATOR = /[\u{1F1E6}-\u{1F1FF}]/u;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? e.name === "__tests__" || e.name === "node_modules"
        ? []
        : walk(join(dir, e.name))
      : /\.(tsx?|jsx?)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

describe("CountryFlag assets", () => {
  it("FLAG_CODES matches the SVG files in public/flags exactly", () => {
    const files = readdirSync(FLAGS_DIR)
      .filter((f) => f.endsWith(".svg"))
      .map((f) => f.replace(/\.svg$/, ""))
      .sort();
    expect([...FLAG_CODES].sort()).toEqual(files);
  });

  it("every stored country code and every language flag has a local asset", () => {
    for (const c of COUNTRY_CODES) expect(flagAssetCode(c), c).toBe(c.toLowerCase());
    for (const o of LOCALE_OPTIONS) expect(flagAssetCode(o.flagCountry), o.value).not.toBeNull();
    for (const l of ["pt-BR", "pt-PT", "en", "es", "fr"])
      expect(flagAssetCode(languageOption(l, "en").flagCountry), l).not.toBeNull();
  });

  it("assets are self-contained SVG: 4:3 viewBox, no script, no external reference", () => {
    for (const f of readdirSync(FLAGS_DIR).filter((x) => x.endsWith(".svg"))) {
      const svg = readFileSync(join(FLAGS_DIR, f), "utf8");
      expect(svg, f).toMatch(/^<svg[^>]*viewBox="0 0 640 480"/);
      expect(svg, f).not.toMatch(/<script|on\w+=|(?:xlink:)?href="(?:https?:)?\/\//i);
    }
  });

  it("representative catalog resolves to the right file", () => {
    for (const c of ["BR", "PT", "FR", "ES", "US", "GB", "DE", "AR", "RU"])
      expect(flagAssetUrl(c)).toBe(`/flags/${c.toLowerCase()}.svg`);
  });
});

describe("CountryFlag component", () => {
  it("renders an <img> of the local SVG; decorative unless labelled", () => {
    const deco = renderToStaticMarkup(<CountryFlag code="BR" />);
    expect(deco).toContain('src="/flags/br.svg"');
    expect(deco).toContain('alt=""');
    expect(deco).toContain('aria-hidden="true"');
    const named = renderToStaticMarkup(<CountryFlag code="fr" label="França" />);
    expect(named).toContain('alt="França"');
    expect(named).not.toContain("aria-hidden");
  });

  it("unknown code → neutral placeholder (no wrong flag, no letters); empty → nothing", () => {
    const unknown = renderToStaticMarkup(<CountryFlag code="XX" label="?" />);
    expect(unknown).toContain('data-country-flag="unknown"');
    expect(unknown).not.toContain("<img");
    expect(unknown).not.toMatch(/>XX</);
    expect(renderToStaticMarkup(<CountryFlag code="" />)).toBe("");
    expect(renderToStaticMarkup(<CountryFlag code={null} />)).toBe("");
  });

  it("no regional-indicator flag emoji remain anywhere in app source", () => {
    const offenders = walk(join(process.cwd(), "src")).filter((f) =>
      REGIONAL_INDICATOR.test(readFileSync(f, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
