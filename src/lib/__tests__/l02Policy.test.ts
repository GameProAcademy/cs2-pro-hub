import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** R-18 / L02 decision (docs/ux1/L02_DECISAO.md): trajectory samples are drawing, never a measure. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "__tests__") return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) ? [p] : [];
  });
}

const ANALYTICAL = [
  ...files("src/lib/metrics"),
  ...files("src/lib/diagnostics"),
  ...files("src/lib/training"),
  ...files("src/lib/coach"),
  ...files("src/lib/combat"),
  ...files("src/lib/utility"),
  "src/lib/coach.functions.ts",
  "src/lib/xray.functions.ts",
  "src/lib/playerDna.ts",
  "src/lib/playerDnaV3.ts",
  "src/lib/pipeline/metrics.ts",
  "src/lib/pipeline/features.ts",
  "src/lib/trainingPriority.functions.ts",
];

/**
 * L02-A (VGL 7.0.1, owner mission 2026-12-03, docs/ux1/L02_DECISAO.md §8): the Coach's tactical
 * context may DESCRIBE observed movement (sample counts, labelled as such) and one replay round's
 * EVENTS. It is the only exception, and it is pinned below: no sample, alive flag, interpolation
 * or position from a trajectory ever reaches it, and no metric / diagnosis / training reads it.
 */
const L02A = new Set(["src/lib/coach/tacticalContext.ts"]);

describe("L02: no metric, diagnosis, training or Coach input comes from trajectories", () => {
  it.each(ANALYTICAL.filter((f) => !L02A.has(f)))("%s does not read trajectory samples", (file) => {
    const src = readFileSync(file, "utf8");
    expect(src).not.toMatch(/replay\/(trajectory|segment)|round_trajectories|roundTrajectories/);
  });

  it("L02-A: the Coach tactical context reads replay EVENTS and movement COUNTS only", () => {
    const src = readFileSync("src/lib/coach/tacticalContext.ts", "utf8");
    expect(src).toContain("L02-A");
    // Never a sample, alive flag, interpolation, trail or player state from a trajectory.
    expect(src).not.toMatch(
      /\.alive\b|interpolable|positionAt|trailUpTo|clutchStart|playerStateAt|round_trajectories|replay\/trajectory/,
    );
    // Only these segment fields are read: events, players' side / isYou, ticks, coverage counts.
    expect(src).not.toMatch(/seg\.players\.[a-z]+\([^)]*\.points/);
    // Nothing analytical imports it (it is presentation context for the Coach only).
    for (const f of ANALYTICAL.filter((x) => !x.startsWith("src/lib/coach")))
      expect(readFileSync(f, "utf8"), f).not.toContain("coach/tacticalContext");
  });

  it("L02-A: the Coach is told movement is never a measure", () => {
    const src = readFileSync("src/lib/coach/coachContext.ts", "utf8");
    expect(src).toMatch(/never time spent, exposure, area control or occupancy probability/);
    expect(src).toMatch(/never describe continuous movement, speed, or a path between two runs/);
    expect(src).toMatch(/where anyone \(teammates or enemies\) was/);
  });

  it("the four not-evaluated death rules give a reason valid for every match type", () => {
    for (const l of ["pt-BR", "pt-PT", "en", "es", "fr"]) {
      const src = readFileSync(`src/i18n/locales/diagnosis/${l}.ts`, "utf8");
      for (const rule of ["exposure", "isolation", "re_peek", "rotation_timing"]) {
        const i = src.indexOf(`"diagnosis.rule.${rule}.body"`);
        expect(i, `${l} ${rule}`).toBeGreaterThan(-1);
        const text = src.slice(i, src.indexOf('\n  "', i + 10));
        expect(text, `${l} ${rule}`).not.toMatch(
          /não (é|são) guardad|not stored|no se guarda|pas gardée/,
        );
        expect(text, `${l} ${rule}`).toMatch(/Replay/);
      }
    }
  });
});
