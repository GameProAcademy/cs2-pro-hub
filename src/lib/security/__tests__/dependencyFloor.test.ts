/**
 * Security Hardening 1.0 — dependency floors for advisories reported by the Lovable dependency scan.
 * seroval < 1.6.10 (GHSA-9wx9-5pv9-3349, RegExp source not escaped in script output) and < 1.6.11
 * (GHSA-f86p-h4j2-7qgj, typed-array constructor name) are pulled in by @tanstack/* (^1.6.7).
 * The override pins the patched release, and the lockfile must resolve exactly that version.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  overrides?: Record<string, string>;
};
const lock = readFileSync(join(root, "bun.lock"), "utf8");

function atLeast(version: string, floor: [number, number, number]): boolean {
  const parts = version.split(".").map((n) => Number.parseInt(n, 10));
  for (let i = 0; i < 3; i += 1) {
    if ((parts[i] ?? 0) !== floor[i]) return (parts[i] ?? 0) > floor[i]!;
  }
  return true;
}

describe("patched seroval", () => {
  it("is pinned by an override", () => {
    expect(pkg.overrides?.["seroval"]).toBe("1.6.11");
  });

  it("is the only seroval the lockfile resolves", () => {
    const resolved = [...lock.matchAll(/"seroval@(\d+\.\d+\.\d+)"/g)].map((m) => m[1]!);
    expect(resolved.length).toBeGreaterThan(0);
    for (const version of resolved) expect(atLeast(version, [1, 6, 11])).toBe(true);
    expect(lock).toContain('"seroval": "1.6.11",');
  });
});
