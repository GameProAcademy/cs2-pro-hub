/**
 * VGL 7.0.1 — Tactical Map Explorer, /maps selection and layout, replay labels, Coach entry points.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { presenceSummary, routeFacts } from "@/components/real/MatchMovement";
import { initialMapFor } from "@/components/real/RealHeatmap";
import {
  EXPLORER_MODES,
  explorerModeOf,
  explorerPatch,
} from "@/components/real/TacticalMapExplorer";
import { dictionaries } from "@/i18n/config";
import type { MatchMovement } from "@/lib/spatial/movement";

const read = (p: string) => readFileSync(p, "utf8");

describe("Tactical Map Explorer — one radar, four modes", () => {
  it("modes come from the URL and switch families cleanly", () => {
    expect(EXPLORER_MODES).toEqual(["kills", "deaths", "routes", "presence"]);
    expect(explorerModeOf({})).toBe("kills");
    expect(explorerModeOf({ layer: "DEATHS" })).toBe("deaths");
    expect(explorerModeOf({ layer: "DEATHS", mode: "routes" })).toBe("routes");
    expect(explorerPatch("deaths")).toEqual({ layer: "DEATHS", mode: undefined });
    expect(explorerPatch("presence")).toEqual({ mode: "presence", layer: undefined });
  });

  it("the Match Room map tab renders the explorer only (no second map block)", () => {
    const room = read("src/components/real/RealMatchRoom.tsx");
    const tab = room.slice(room.indexOf('tab === "map"'), room.indexOf("<RealReplayPage"));
    expect(tab).toContain("<TacticalMapExplorer");
    expect(tab).not.toContain("MatchMovementPanel");
    expect(tab).not.toContain("<RealHeatmapPage");
    const ex = read("src/components/real/TacticalMapExplorer.tsx");
    // Exactly one of the two radars is mounted at a time.
    expect(ex).toMatch(/mode === "kills" \|\| mode === "deaths" \? \(\s*<RealHeatmapPage/);
    expect(ex).toContain("explorer");
  });

  it("each mode shows only its controls; routes keep gaps and presence keeps its name", () => {
    const mv = read("src/components/real/MatchMovement.tsx");
    expect(mv).toMatch(/mode === "routes" \? \(\s*<label/); // round only for routes
    expect(mv).toContain("One polyline per unbroken run");
    expect(mv).not.toMatch(/tempo de perman|exposi|controle de [aá]rea/i);
    const pt = dictionaries["pt-BR"] as Record<string, string>;
    expect(pt["vgl71.mode.presence"]).toBe("Presença amostrada");
    expect(pt["vgl71.mode.presence.semantics"]).toMatch(/não é tempo de permanência/);
  });

  it("presence summary and route facts are counts, never estimates", () => {
    const m = {
      presence: [
        { level: "default", side: "CT", cx: 1, cy: 1, samples: 3 },
        { level: "default", side: "T", cx: 1, cy: 1, samples: 2 },
        { level: "lower", side: "T", cx: 4, cy: 4, samples: 7 },
      ],
    } as unknown as MatchMovement;
    expect(presenceSummary(m, "default", "ALL")).toMatchObject({
      total: 5,
      bySide: { CT: 3, T: 2 },
      max: 5,
    });
    expect(presenceSummary(m, "default", "CT").total).toBe(3);
    expect(
      routeFacts(
        {
          round: 1,
          side: "CT",
          stepTicks: 64,
          lines: [
            {
              level: "default",
              points: [
                [0, 0],
                [1, 1],
              ],
            },
            { level: "lower", points: [[2, 2]] },
          ],
          aliveSamples: 3,
          possibleSamples: 6,
        },
        "default",
      ),
    ).toEqual({
      runs: 1,
      plottedSamples: 2,
      aliveSamples: 3,
      possibleSamples: 6,
      otherLevelRuns: 1,
    });
  });
});

describe("/maps — selected map, layout, gallery", () => {
  it("arrives on the best ranked map the player has played; else the server default", () => {
    const ranking = { best: { map: "nuke" } } as never; // Cs2MapCode is the bare code
    expect(initialMapFor(ranking, [{ map: "de_mirage" }, { map: "de_nuke" }])).toBe("de_nuke");
    expect(initialMapFor(ranking, [{ map: "de_mirage" }])).toBeNull();
    expect(initialMapFor(null, [{ map: "de_nuke" }])).toBeNull();
  });

  it("the identity panel follows the viewed map (never always ranking.best)", () => {
    const src = read("src/components/real/RealHeatmap.tsx");
    expect(src).not.toContain("BestMapIdentity");
    expect(src).toMatch(/function SelectedMapIdentity[\s\S]*tierOf\(ranking, h\.map\)/);
    expect(src).toContain("<MapIdentityPanel key={h.map}");
  });

  it("picking a map is a history step; filters on the same map replace it", () => {
    const route = read("src/routes/_authenticated/maps.tsx");
    expect(route).toContain("replace: (next.map ?? null) === (search.map ?? null)");
    expect(read("src/components/real/RealHeatmap.tsx")).toContain(
      "onPick={(map) => onSearch({ ...search, map, level: undefined })}",
    );
  });

  it("radar fills its card; the side panel is a fluid column beside it", () => {
    const src = read("src/components/real/RealHeatmap.tsx");
    expect(src).not.toContain("max-w-[640px]");
    expect(read("src/components/real/MatchMovement.tsx")).not.toContain("max-w-[720px]");
    expect(src).toContain("aspect-square w-full min-w-0 max-w-none");
    expect(src).toContain("lg:grid-cols-[minmax(0,1fr)_clamp(16rem,28%,22rem)]");
  });

  it("the gallery is ONE row (equal columns, internal scroll) whatever the number of maps", () => {
    const src = read("src/components/real/RealHeatmap.tsx");
    const g = src.slice(src.indexOf("function MapGallery"));
    expect(g).toContain("grid-flow-col");
    expect(g).toContain("auto-cols-[minmax(8.5rem,1fr)]");
    expect(g).toContain("overflow-x-auto");
    expect(g).not.toMatch(/grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5/);
  });
});

describe("replay labels and Coach entry points", () => {
  it("labels are laid out in their own layer; markers keep their positions", () => {
    const src = read("src/components/real/RealReplay.tsx");
    expect(src).toContain("layoutLabels(labelItems");
    expect(src).toContain("data-replay-labels");
    expect(src).toMatch(/role="button"\s+tabIndex=\{0\}/);
  });

  it.each([
    ["src/components/real/RealHeatmap.tsx", "vgl71.ask.map"],
    ["src/components/real/RealMatchRoom.tsx", "vgl71.ask.match"],
    ["src/components/real/RealReplay.tsx", "vgl71.ask.round"],
    ["src/components/real/RealDeathReview.tsx", "vgl71.ask.death"],
    ["src/components/moments/RealMoments.tsx", "vgl71.ask.moment"],
    ["src/components/real/RealDna.tsx", "vgl71.ask.dna"],
    ["src/components/arsenal/ArsenalPage.tsx", "vgl71.ask.arsenal"],
    ["src/components/training/RealTrainingPlan.tsx", "vgl71.ask.training"],
  ])("%s opens the ONE Coach with a suggestion (%s)", (file, key) => {
    const src = read(file);
    expect(src).toContain("<AskCoachButton");
    expect(src).toContain(`t("${key}")`);
  });

  it("every vgl71 key exists, non-empty and with the same placeholders, in 5 locales", () => {
    const base = dictionaries["pt-BR"] as Record<string, string>;
    const keys = Object.keys(base).filter((k) => k.startsWith("vgl71."));
    expect(keys.length).toBeGreaterThan(30);
    const ph = (s: string) =>
      [...s.matchAll(/\{(\w+)\}/g)]
        .map((m) => m[1])
        .sort()
        .join(",");
    for (const l of ["en", "es", "fr", "pt-PT"] as const) {
      const d = dictionaries[l] as Record<string, string>;
      for (const k of keys) {
        expect(d[k], `${l} ${k}`).toBeTruthy();
        expect(ph(d[k]!), `${l} ${k}`).toBe(ph(base[k]!));
      }
    }
  });
});
