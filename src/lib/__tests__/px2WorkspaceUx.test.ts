/**
 * PX 2.0 fechamento — Times workspace UX: hand-over animation rules, accordion groups, TIMES
 * title, mini-card without a permanent selection outline, "Elenco" in five languages.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearDrawerTarget,
  drawerOpenOnMount,
  setHandOver,
  takeHandOver,
} from "@/components/layout/teamWorkspaceTransition";

const read = (p: string) => readFileSync(p, "utf8");
const shell = read("src/components/layout/AppShell.tsx");
const fx = read("src/components/layout/teamWorkspaceTransition.ts");

describe("hand-over (one use, right instance, short-lived)", () => {
  afterEach(() => vi.useRealTimers());

  it("is taken by the matching kind and sidebar instance, never replayed on a later page", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    setHandOver(
      { kind: "enter", from: { top: 300, left: 12 }, drawer: false, keyboard: false },
      "/team",
    );
    expect(takeHandOver("exit", false)).toBeNull();
    expect(takeHandOver("enter", true)).toBeNull(); // the drawer is not the desktop sidebar
    expect(takeHandOver("enter", false)).toMatchObject({
      from: { top: 300, left: 12 },
      elapsed: 0,
    });
    // the router swaps the page's own <AppShell> in mid-animation: same motion, resumed
    vi.setSystemTime(1_000_000 + 500);
    expect(takeHandOver("enter", false)?.elapsed).toBe(500);
    // after the second half, nothing plays again (internal navigation, refresh)
    vi.setSystemTime(1_000_000 + 2_000);
    expect(takeHandOver("enter", false)).toBeNull();
  });

  it("a stale hand-over is dropped", () => {
    vi.useFakeTimers();
    vi.setSystemTime(2_000_000);
    setHandOver(
      { kind: "exit", from: { top: 150, left: 12 }, drawer: true, keyboard: false },
      "/dashboard",
    );
    vi.setSystemTime(2_000_000 + 5_000);
    expect(takeHandOver("exit", true)).toBeNull();
  });

  it("the drawer reopens only on the destination page, until the user closes it", () => {
    vi.useFakeTimers();
    vi.setSystemTime(3_000_000);
    setHandOver(
      { kind: "enter", from: { top: 444, left: 12 }, drawer: true, keyboard: false },
      "/team",
    );
    expect(drawerOpenOnMount("/dashboard")).toBe(false);
    expect(drawerOpenOnMount("/team")).toBe(true);
    expect(drawerOpenOnMount("/team")).toBe(true); // a second mount of the same page too
    clearDrawerTarget();
    expect(drawerOpenOnMount("/team")).toBe(false);
    // desktop hand-overs never open the drawer
    setHandOver(
      { kind: "enter", from: { top: 444, left: 12 }, drawer: false, keyboard: false },
      "/team",
    );
    expect(drawerOpenOnMount("/team")).toBe(false);
  });

  it("transform/opacity only, ~1.1 s total, reduced motion respected", () => {
    // keyframes only touch opacity and transform (no layout properties)
    for (const kf of fx.match(/\{ (opacity|transform)[^}]*\}/g) ?? [])
      expect(kf).toMatch(/^\{ (opacity: [01], )?transform: /);
    expect(fx).toContain('"(prefers-reduced-motion: reduce)"');
    // leave (≈11 items) + move + staggered arrival stays within 0.9–1.3 s
    const t = {
      leaveStep: 22,
      leave: 200,
      move: 380,
      arriveDelay: 260,
      arriveStep: 45,
      arrive: 240,
    };
    expect(fx).toContain(
      "leaveStep: 22,\n  leave: 200,\n  move: 380,\n  arriveDelay: 260,\n  arriveStep: 45,\n  arrive: 240,",
    );
    // main menu leaves (11 items), then title glides while card/Voltar and 5 groups arrive
    const enter = 10 * t.leaveStep + t.leave + t.arriveDelay + (2 + 4) * t.arriveStep + t.arrive;
    expect(enter).toBeGreaterThanOrEqual(900);
    expect(enter).toBeLessThanOrEqual(1300);
  });
});

describe("AppShell wiring", () => {
  it("both halves start only from a click, never with reduced motion or in the compact sidebar", () => {
    const enter = shell.slice(
      shell.indexOf("async function enterTimes"),
      shell.indexOf('<nav ref={root} className="space-y-4"'),
    );
    const back = shell.slice(
      shell.indexOf("function back("),
      shell.indexOf('<nav ref={root} className="space-y-3"'),
    );
    expect(enter.length).toBeGreaterThan(200);
    expect(back.length).toBeGreaterThan(200);
    for (const h of [enter, back]) {
      expect(h).toMatch(/if \(\s*!el \|\|[\s\S]{0,80}reducedMotion\(\) \|\|\s*e\.button !== 0/);
      expect(h).toContain("e.preventDefault();");
    }
    expect(enter).toMatch(/!el \|\|\s*compact \|\|/);
    expect(shell.match(/setHandOver\(/g)).toHaveLength(2);
    expect(shell).toContain('setHandOver({ kind: "enter", from, drawer, keyboard }, "/team")');
    expect(shell).toContain('setHandOver({ kind: "exit", from, drawer, keyboard }, "/dashboard")');
    // focus follows only a keyboard activation (no ring left behind after a mouse click)
    expect(shell.match(/const keyboard = e\.detail === 0;/g)).toHaveLength(2);
    expect(
      shell.match(/if \(h\.keyboard && document\.activeElement === document\.body\)/g),
    ).toHaveLength(2);
    expect(shell).toContain("useState(() => drawerOpenOnMount(pathname))");
    expect(shell).toContain("if (!open) clearDrawerTarget();");
    expect(shell).toContain('takeHandOver("enter", drawer)');
    expect(shell).toContain('takeHandOver("exit", drawer)');
  });

  it("animates only for a server-reported member; otherwise a plain navigation", () => {
    expect(shell).toContain(
      'const member = !!state && teamNavMode(toNavInput(state)) === "member";',
    );
    expect(shell).toMatch(/if \(!member\) \{[\s\S]{0,300}void navigate\(\{ to: "\/team" \}\);/);
    // feedback starts at once: the leave animation runs while membership is read
    const enter = shell.slice(shell.indexOf("async function enterTimes"));
    expect(enter.indexOf("const leave = leaveInSequence(items")).toBeLessThan(
      enter.indexOf("await Promise.race("),
    );
    expect(enter).toContain("for (const a of item.getAnimations()) a.cancel();");
    // the workspace itself still renders from the server state only
    expect(shell).toContain(
      '!compact && active?.id === "team" && teamNav.mode === "member" ? teamNav.state?.team : null',
    );
  });

  it("order: Voltar, mini-card, TIMES title (main-menu icon), groups", () => {
    const ws = shell.slice(
      shell.indexOf("function TeamWorkspace"),
      shell.indexOf("function NavLinks"),
    );
    const iBack = ws.indexOf("data-team-workspace-back\n");
    const iCard = ws.indexOf("data-team-workspace-card\n");
    const iTitle = ws.indexOf("data-team-workspace-title\n");
    const iGroups = ws.indexOf("<TeamSections");
    expect(iBack).toBeGreaterThan(0);
    expect(iCard).toBeGreaterThan(iBack);
    expect(iTitle).toBeGreaterThan(iCard);
    expect(iGroups).toBeGreaterThan(iTitle);
    expect(ws).toContain('const timesArea = areaOf("/team");');
    expect(ws).toContain("<timesArea.icon");
    // mini-card: no permanent selected outline, hover + keyboard focus kept
    expect(ws).not.toContain("border-primary/50");
    expect(ws).not.toContain("shadow-[inset_3px_0_0_0_var(--primary)]");
    expect(ws).toContain("focus-visible:ring-2");
    expect(ws).not.toContain("px2-team-enter");
  });

  it("groups: accordion, animated, closed lists inert, names never wrap", () => {
    const sec = shell.slice(
      shell.indexOf("function TeamSections"),
      shell.indexOf("function AreaLink"),
    );
    expect(sec).toContain("const open = openGroup === g.id;");
    expect(sec).toContain("onClick={() => setOpenGroup(open ? null : g.id)}");
    expect(sec).toContain("requestAnimationFrame(() => setOpenGroup(activeGroup))");
    expect(sec).toContain("inert={!open}");
    expect(sec).toContain('open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"');
    expect(sec).toContain('<span className="min-w-0 flex-1 truncate">{t(g.labelKey)}</span>');
    expect(sec).not.toContain("whitespace-normal");
    expect(shell).not.toContain("teamGroupsStore");
  });
});

describe('group 04 is "Elenco" in five languages', () => {
  it.each([
    ["pt-BR", "Elenco"],
    ["pt-PT", "Plantel"],
    ["en", "Roster"],
    ["es", "Plantilla"],
    ["fr", "Effectif"],
  ])("%s", (loc, label) => {
    expect(read(`src/i18n/locales/nav1/${loc}.ts`)).toContain(`"nav1.team.roster": "${label}",`);
  });
});

describe("a frozen animation never holds the navigation", () => {
  afterEach(() => vi.useRealTimers());

  it("leaveInSequence resolves after the expected time even if the animations never finish", async () => {
    vi.useFakeTimers();
    const { leaveInSequence, LEAVE_MARGIN_MS, T } =
      await import("@/components/layout/teamWorkspaceTransition");
    const finishes: number[] = [];
    // A hidden tab: animations exist but their `finished` promise never settles.
    const fake = (i: number) => {
      const el = Object.create(HTMLElement.prototype) as HTMLElement;
      el.animate = (() => ({
        finished: new Promise(() => {}),
        finish: () => finishes.push(i),
      })) as unknown as HTMLElement["animate"];
      return el;
    };
    const g = globalThis as { HTMLElement?: unknown };
    const hadHtmlElement = "HTMLElement" in g;
    if (!hadHtmlElement) g.HTMLElement = class {};
    let resolved = false;
    void leaveInSequence([fake(0), fake(1), fake(2)], { x: -10 }).then(() => (resolved = true));
    await vi.advanceTimersByTimeAsync(2 * T.leaveStep + T.leave + LEAVE_MARGIN_MS - 1);
    expect(resolved).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect(resolved).toBe(true);
    expect(finishes).toEqual([0, 1, 2]); // jumped to the end, no half-faded menu left behind
  });
});
