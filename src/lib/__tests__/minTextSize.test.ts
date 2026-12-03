import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "__tests__" ? [] : files(p);
    return p.endsWith(".tsx") ? [p] : [];
  });
}

/**
 * The VGL and upload smokes fail on any text under 12 px. Arbitrary sizes below 0.75rem
 * (text-[0.68rem] etc.) slipped in on /dashboard (Arsenal strip) and /upload (data sources);
 * this keeps them from coming back. `text-xs` (12 px) is the floor.
 */
describe("minimum text size", () => {
  it("no arbitrary font size under 0.75rem / 12px in app components", () => {
    const offenders: string[] = [];
    for (const f of files("src"))
      for (const m of readFileSync(f, "utf8").matchAll(/text-\[(\d*\.?\d+)(rem|px)\]/g)) {
        const px = m[2] === "rem" ? Number(m[1]) * 16 : Number(m[1]);
        if (px < 12) offenders.push(`${f}: ${m[0]}`);
      }
    expect(offenders).toEqual([]);
  });
});
