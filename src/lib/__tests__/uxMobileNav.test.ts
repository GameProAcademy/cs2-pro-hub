/**
 * UX mobile 1.0 — navigation motion and selected-state consistency (AppShell).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const shell = readFileSync("src/components/layout/AppShell.tsx", "utf8");
const css = readFileSync("src/styles.css", "utf8");

describe("main-menu entrance", () => {
  const main = shell.slice(
    shell.indexOf("function MainNav"),
    shell.indexOf("async function enterTimes"),
  );

  it("drawer: on every opening; desktop: once per page load; never with a Times hand-over", () => {
    expect(main).toContain("const play = drawer || !mainIntroPlayed;");
    expect(main).toContain("mainIntroPlayed = true;");
    expect(main).toMatch(
      /if \(!h\) \{[\s\S]{0,700}arriveInSequence\(\s*\[\.\.\.el\.querySelectorAll\("\[data-nav-area\]"\)\],\s*\{ y: -6 \}/,
    );
    // the hand-over keeps its own choreography (exit second half) — the entrance returns before it
    expect(main.indexOf("return;\n    }\n    mainIntroPlayed = true;")).toBeGreaterThan(0);
  });

  it("respects prefers-reduced-motion", () => {
    expect(main).toContain("if (play && !reducedMotion())");
  });
});

describe("mobile drawer opens and closes with motion", () => {
  it("slide + fade from the left, reverse on close, overlay fades", () => {
    for (const c of [
      "data-[state=open]:slide-in-from-left",
      "data-[state=closed]:slide-out-to-left",
      "data-[state=open]:fade-in-0",
      "data-[state=closed]:fade-out-0",
    ])
      expect(shell).toContain(c);
    expect(shell).toContain("data-mobile-menu-overlay");
  });

  it("a drawer reopened by a hand-over does not slide in again; closing resets it", () => {
    expect(shell).toContain(
      "const [drawerFromHandOver, setDrawerFromHandOver] = useState(mobileOpen);",
    );
    expect(shell).toContain("!drawerFromHandOver &&");
    expect(shell).toMatch(
      /const setMobileOpen = \(open: boolean\) => \{[\s\S]{0,120}setDrawerFromHandOver\(false\);/,
    );
  });

  it("reduced motion: drawer and overlay without animation", () => {
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{\s*\[data-mobile-menu\],\s*\[data-mobile-menu-overlay\]\s*\{\s*animation: none !important;/,
    );
  });
});

describe("selected state and support colour", () => {
  it("no diamond next to the selected sub-item; the vertical line stays", () => {
    const sec = shell.slice(
      shell.indexOf("function SectionLink"),
      shell.indexOf("function TeamSections"),
    );
    expect(sec).not.toContain("rotate-45");
    expect(sec).toContain("before:bg-primary");
    expect(sec).toContain(
      '<span aria-hidden className="size-1.5 shrink-0" data-nav-section-spacer />',
    );
  });

  it("Tutorial e Suporte inactive uses the same grey as other inactive items; active keeps ACTIVE_ITEM", () => {
    expect(shell).toMatch(
      /isOnPath\(pathname, "\/support"\)\s*\?\s*ACTIVE_ITEM\s*:\s*"font-medium text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"/,
    );
    // same grey as AreaLink's inactive rows
    expect(shell).toContain(
      "text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
    );
  });
});

describe("UX 1.1 — Times workspace sub-items match the main menu sub-list", () => {
  const ws = shell.slice(
    shell.indexOf("function TeamSections"),
    shell.indexOf("function AreaLink"),
  );

  it("group items and loose items sit on a left rule inside the workspace", () => {
    expect(shell).toContain(
      'const WORKSPACE_SUBLIST = "mb-1 ml-4 mt-0.5 border-l border-sidebar-border pl-2";',
    );
    expect(ws).toContain('cn("space-y-0.5", workspace && WORKSPACE_SUBLIST)');
    expect(ws.match(/workspace && WORKSPACE_SUBLIST/g)?.length).toBe(2);
  });

  it("the animated clipping box wraps the list, so the lime marker on the rule is not cut", () => {
    expect(ws).toMatch(
      /<div className="min-h-0 overflow-hidden">\s*<ul\s+className=\{cn\("space-y-0\.5", workspace && WORKSPACE_SUBLIST\)\}/,
    );
    expect(ws).not.toContain("min-h-0 space-y-0.5 overflow-hidden");
  });

  it("no diamond anywhere in the shell (sidebar and the phone section bar)", () => {
    expect(shell).not.toContain("rotate-45");
  });
});
