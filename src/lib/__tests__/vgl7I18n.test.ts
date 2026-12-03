import { describe, expect, it } from "vitest";

import { vgl7En } from "@/i18n/locales/vgl7/en";
import { vgl7Es } from "@/i18n/locales/vgl7/es";
import { vgl7Fr } from "@/i18n/locales/vgl7/fr";
import { vgl7PtBR } from "@/i18n/locales/vgl7/pt-BR";
import { vgl7PtPT } from "@/i18n/locales/vgl7/pt-PT";

describe("VGL 7.0 — every key in the five languages", () => {
  const base = Object.keys(vgl7PtBR).sort();
  it.each([
    ["en", vgl7En],
    ["es", vgl7Es],
    ["fr", vgl7Fr],
    ["pt-PT", vgl7PtPT],
  ] as const)("%s has the same keys, all non-empty", (_, dict) => {
    expect(Object.keys(dict).sort()).toEqual(base);
    for (const v of Object.values(dict)) expect(String(v).trim().length).toBeGreaterThan(0);
  });
  it("placeholders match across locales", () => {
    const ph = (s: string) => (s.match(/\{[a-z]+\}/gi) ?? []).sort().join(",");
    for (const k of base) {
      const want = ph(String(vgl7PtBR[k as keyof typeof vgl7PtBR]));
      for (const d of [vgl7En, vgl7Es, vgl7Fr, vgl7PtPT])
        expect(ph(String(d[k as keyof typeof d])), k).toBe(want);
    }
  });
});
