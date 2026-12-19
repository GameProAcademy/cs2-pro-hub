/**
 * PX 2.0 — Times workspace and "Painel inicial". Pure rules + source wiring: membership always
 * comes from the server team state, the preference never grants anything, one redirect per
 * sign-in, five languages.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import {
  consumeSignIn,
  markSignIn,
  readStartPanel,
  START_PANEL_MARK_TTL_MS,
  startPanelTarget,
} from "@/lib/startPanel";
import { teamNavMode, type TeamNavInput } from "@/lib/team/teamNav";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const perms = {
  staff: false,
  invite: false,
  manageApplications: false,
  publishListing: false,
  editBoard: false,
};
const state = (status: string | null, request: string | null = null): TeamNavInput =>
  ({
    team: status ? { status, myRole: "player", perms } : null,
    request: request ? { status: request } : null,
  }) as TeamNavInput;

describe("start panel rule", () => {
  it("defaults to personal for anything but an explicit 'team'", () => {
    expect(readStartPanel(undefined)).toBe("personal");
    expect(readStartPanel({})).toBe("personal");
    expect(readStartPanel({ start_panel: "TEAM" })).toBe("personal");
    expect(readStartPanel({ start_panel: "admin" })).toBe("personal");
    expect(readStartPanel({ start_panel: "team" })).toBe("team");
  });

  it("team panel only for a member; never for removed / left / pending / none", () => {
    const member = (s: TeamNavInput) => teamNavMode(s) === "member";
    // member / captain / owner share the membership row (role does not matter)
    expect(startPanelTarget({ pref: "team", member: member(state("active")) })).toBe("/team");
    // suspended teams keep their members (server rule): the panel still opens
    expect(startPanelTarget({ pref: "team", member: member(state("suspended")) })).toBe("/team");
    // removed or left → no active membership row → no team
    expect(startPanelTarget({ pref: "team", member: member(state(null)) })).toBeNull();
    // a pending activation request is not a team
    expect(startPanelTarget({ pref: "team", member: member(state(null, "pending")) })).toBeNull();
    // the personal choice never redirects
    expect(startPanelTarget({ pref: "personal", member: true })).toBeNull();
  });
});

describe("one redirect per sign-in", () => {
  beforeEach(() => {
    const mem = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      sessionStorage: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, v),
        removeItem: (k: string) => void mem.delete(k),
      },
    };
  });

  it("the marker is consumed once and expires", () => {
    expect(consumeSignIn()).toBe(false);
    markSignIn(1_000);
    expect(consumeSignIn(2_000)).toBe(true);
    expect(consumeSignIn(2_000)).toBe(false); // no loop
    markSignIn(1_000);
    expect(consumeSignIn(1_000 + START_PANEL_MARK_TTL_MS)).toBe(false);
  });
});

describe("wiring", () => {
  const shell = read("src/components/layout/AppShell.tsx");
  it("workspace only for a server-reported member, only on Times pages, not in compact mode", () => {
    expect(shell).toContain(
      '!compact && active?.id === "team" && teamNav.mode === "member" ? teamNav.state?.team : null',
    );
    expect(shell).toContain("data-team-workspace-back");
    expect(shell).toContain('to="/team"');
    expect(shell).toContain('data-team-logo="official"');
    expect(shell).toContain('data-team-logo="fallback"');
    expect(shell).toContain(
      "<TeamSections items={items} section={section} onNavigate={onNavigate} workspace />",
    );
    // PX 2.0 fechamento: no CSS entrance replayed on every page — hand-over only (see px2WorkspaceUx).
    expect(read("src/styles.css")).not.toContain("px2-team-enter");
  });

  it("the team logo is signed server-side for the caller's own team", () => {
    const core = read("src/lib/team/teamCore.functions.ts");
    expect(core).toContain("team:teams(id, slug, name, tag, status, logo_path)");
    expect(core).toContain("await teamMedia([], logoPath)");
  });

  it("preference card is member-only, below the photo; login marks, dashboard consumes", () => {
    const card = read("src/components/profile/StartPanelCard.tsx");
    expect(card).toContain('team.mode !== "member"');
    expect(read("src/routes/_authenticated/profile.tsx")).toMatch(
      /<AvatarCard embedded \/>[\s\S]{0,120}<StartPanelCard \/>/,
    );
    expect(read("src/routes/auth/gamepro.tsx")).toContain("markSignIn();");
    const hook = read("src/components/team/useStartPanelRedirect.ts");
    expect(hook.indexOf("consumeSignIn()")).toBeLessThan(hook.indexOf("getMyTeamState()"));
    expect(hook).toContain('teamNavMode(toNavInput(state)) === "member"');
    // PX 2.0 fechamento: the first authenticated page consumes the marker; only /dashboard redirects.
    expect(read("src/components/layout/AppShell.tsx")).toContain(
      "useStartPanelRedirect(pathname);",
    );
    expect(hook).toContain('if (!consumeSignIn() || pathname !== "/dashboard") return;');
    // Every sign-in path marks it after the session exists (password, FACEIT, e-mail link);
    // the MFA step comes after the marker and the 10-minute TTL covers it.
    for (const f of ["src/routes/auth/faceit.tsx", "src/routes/auth/link.tsx"]) {
      const src = read(f);
      expect(src.indexOf("markSignIn();")).toBeGreaterThan(src.indexOf("verifyOtp("));
      expect(src.indexOf("markSignIn();")).toBeLessThan(src.indexOf("mfaStep()) ==="));
    }
    // Same section-title treatment as "Foto de perfil"; no fieldset rule behind the title.
    const panel = read("src/components/profile/StartPanelCard.tsx");
    expect(panel).not.toContain("<fieldset");
    expect(panel).not.toContain("<legend");
    expect(panel).toContain(
      'className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground"',
    );
    expect(read("src/components/profile/AvatarCard.tsx")).toContain(
      '<p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">',
    );
  });

  it("texts exist in the five languages", async () => {
    const mods = await Promise.all([
      import("@/i18n/locales/px2/pt-BR"),
      import("@/i18n/locales/px2/en"),
      import("@/i18n/locales/px2/es"),
      import("@/i18n/locales/px2/fr"),
      import("@/i18n/locales/px2/pt-PT"),
    ]);
    const dicts = mods.map((m) => Object.values(m)[0] as Record<string, string>);
    const keys = Object.keys(dicts[0]!);
    expect(keys.length).toBeGreaterThan(10);
    for (const d of dicts) expect(Object.keys(d).sort()).toEqual([...keys].sort());
  });
});
