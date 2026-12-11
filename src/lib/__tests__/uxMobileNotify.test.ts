/**
 * UX mobile 1.0 — notifications panel: items enter one by one on opening only.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync("src/components/notifications/NotificationComponents.tsx", "utf8");
const css = readFileSync("src/styles.css", "utf8");
const bell = src.slice(src.indexOf("export function NotificationBell"));

describe("notification panel entrance", () => {
  it("captures the items present at opening, once per opening", () => {
    expect(bell).toContain(
      "if (open && shown && enterIds === null) setEnterIds(new Set(shown.map((n) => n.id)));",
    );
    expect(bell).toMatch(/const setOpen = \(v: boolean\) => \{\s*if \(!v\) setEnterIds\(null\);/);
  });

  it("only those items animate (refetches / new arrivals never replay the list)", () => {
    expect(bell).toContain("const enters = enterIds === null || enterIds.has(n.id);");
    expect(bell).toContain('enters && "ux-rise"');
    expect(bell).toContain("animationDelay: `${60 + i * NOTIFY_STEP_MS}ms`");
  });

  it("order, reading, counting and links unchanged", () => {
    expect(bell).toContain("list.data.items.slice(0, 8).map((n, i) => {");
    expect(bell).toContain("if (!n.readAt) void mark.run({ ids: [n.id], read: true });");
    expect(bell).toContain("refetchInterval: 60_000");
  });

  it("small rise + fade; none with reduced motion", () => {
    expect(css).toContain("@keyframes ux-rise");
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{\s*\.ux-rise\s*\{\s*animation: none;/,
    );
  });
});
