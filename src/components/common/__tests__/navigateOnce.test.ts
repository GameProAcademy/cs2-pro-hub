/**
 * Redirect loop (found 2026-12-10 while validating account deactivation): TanStack's `<Navigate>`
 * navigates again whenever its props object changes, so a gate that re-renders during the pending
 * redirect started a new navigation on every render and froze the tab ("Out of Memory"). It hit
 * any visitor without a live session on an authenticated page (revoked session, deactivated
 * account, or simply signed out). Reproduced and verified fixed against a local production build
 * (revoked reload, no session, open page then revoked).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(process.cwd(), "src");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "__tests__" ? [] : files(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });

describe("redirects navigate once", () => {
  it("no component renders TanStack's raw <Navigate>", () => {
    const offenders = files(root)
      .filter((f) => !f.endsWith("components/common/NavigateOnce.tsx"))
      .filter((f) => /<Navigate[\s/>]/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("NavigateOnce keeps the first target and fires a single navigation per mount", () => {
    const src = readFileSync(join(root, "components/common/NavigateOnce.tsx"), "utf8");
    expect(src).toContain("const target = useRef(props);");
    expect(src).toMatch(
      /if \(fired\.current\) return;\s*fired\.current = true;\s*void navigate\(target\.current\);/,
    );
    expect(src).toContain("}, [navigate]);");
  });

  it("the authenticated, admin, team and reactivation gates use it", () => {
    for (const f of [
      "routes/_authenticated/route.tsx",
      "routes/_authenticated/admin/route.tsx",
      "routes/reactivate.tsx",
      "components/team/PlayerOnlyGate.tsx",
    ]) {
      expect(readFileSync(join(root, f), "utf8")).toContain("<NavigateOnce ");
    }
  });
});
