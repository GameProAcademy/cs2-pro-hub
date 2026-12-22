/**
 * Profile Experience 2.0 — areas in the URL, one draft, main role/goal rules, honest states and the
 * public-visibility list kept in step with the server whitelist.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { I18nProvider } from "@/i18n";
import { dictionaries, type Locale } from "@/i18n/config";
import type { PlayerProfilePayload } from "@/lib/profile.functions";
import {
  draftFromProfile,
  draftToInput,
  isDraftDirty,
  makePrimaryGoal,
  toggleGoal,
  toggleRole,
} from "@/lib/profile/profileDraft";
import { GOAL_ICON, ROLE_ICON } from "@/lib/profile/profileIcons";
import { parseProfileTab, PROFILE_TABS } from "@/lib/profile/profileTabs";
import { GOAL_CODES, TEAM_ROLE_CODES } from "@/lib/profile/taxonomy";
import { evaluateVerification } from "@/lib/profile/verification";

vi.mock("@tanstack/react-router", async (orig) => {
  const a = await orig<typeof import("@tanstack/react-router")>();
  return {
    ...a,
    Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
      <a href={to} data-rest={Object.keys(rest).length}>
        {children}
      </a>
    ),
  };
});

const { resolvePrimaryRole } = await import("@/lib/profile.functions");
const { PlayerSummary, PrimaryGoalCard } = await import("@/components/profile/PlayerSummary");
const { heroFallbackMap } = await import("@/components/profile/ProfileHero");
const { accountActionKey } = await import("@/components/profile/IdentitiesCard");
const { PRIVATE_ITEMS, PUBLIC_ITEMS } = await import("@/components/profile/ProfilePrivacy");
const { mapAssets } = await import("@/lib/cs2/assets");

const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];
const read = (p: string) => readFileSync(p, "utf8");
const dict = (l: Locale) => dictionaries[l] as Record<string, string>;

const PROFILE: PlayerProfilePayload = {
  playerId: "p1",
  displayName: "Lucas",
  email: "lucas@example.com",
  nickname: "Nova",
  country: "BR",
  mainPlatform: "FACEIT",
  currentLevel: "ADVANCED",
  experience: "MORE_5Y",
  team: null,
  roleCodes: ["ENTRY", "RIFLER"],
  primaryRoleCode: "RIFLER",
  goals: [
    { code: "AIM_MECHANICS", isPrimary: false },
    { code: "CLIMB_RATING", isPrimary: true },
  ],
  identities: [],
  connections: [],
  nicknameHistory: [],
};
const html = (node: ReactNode, locale: Locale = "pt-BR") =>
  renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider initialLocale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  ).replaceAll("<!-- -->", "");

describe("areas", () => {
  it("only known areas are accepted; the overview keeps a clean URL", () => {
    expect(PROFILE_TABS).toEqual(["overview", "competitive", "accounts", "privacy", "security"]);
    expect(parseProfileTab("privacy")).toBe("privacy");
    for (const bad of ["overview", "xyz", "", null, 3, ["privacy"]])
      expect(parseProfileTab(bad)).toBeUndefined();
  });

  it("every previous feature is still on the page, each in one area", () => {
    const p = read("src/routes/_authenticated/profile.tsx");
    const area = (name: string) => {
      const from = p.indexOf(`<TabsContent value="${name}"`);
      expect(from, name).toBeGreaterThan(0);
      return p.slice(from, p.indexOf("</TabsContent>", from));
    };
    for (const [name, parts] of Object.entries({
      overview: [
        "<PlayerSummary",
        "<PrimaryGoalCard",
        "<SpecialtyStrip",
        "<ProfileMapPool",
        "<ProfileTeamCard",
        "<NicknameHistoryCard",
        "<VerificationCard",
        "<IdentitiesCard compact",
        "<SeuPasseCard compact",
        "<PrivacySummaryCard",
      ],
      competitive: ["<CompetitiveIdentityForm", "<AvatarCard embedded", "<StartPanelCard"],
      accounts: ["<IdentitiesCard embedded", "<AccountStatesLegend"],
      privacy: ["<PublicProfileCard", "<MarketingConsentCard", "<PublicVisibilityCard"],
      security: ["<MfaCard", "<PasswordCard", "<GameProIdCard", "<SupportCard"],
    }))
      for (const part of parts) expect(area(name), `${name} ${part}`).toContain(part);
    // Leaving with unsaved changes is guarded from every area, not only from the form.
    expect(p.indexOf("<LeaveGuard")).toBeGreaterThan(p.lastIndexOf("</TabsContent>"));
  });
});

describe("draft", () => {
  const base = draftFromProfile(PROFILE);
  it("starts from the saved values with the main goal first; the country is only suggested", () => {
    expect(base.goalCodes).toEqual(["CLIMB_RATING", "AIM_MECHANICS"]);
    expect(base.primaryRole).toBe("RIFLER");
    expect(draftFromProfile(PROFILE, "PT").country).toBe("BR");
    expect(draftFromProfile({ ...PROFILE, country: null }, "PT").country).toBe("PT");
  });

  it("dirty means a real difference: order and outer spaces do not count, the main goal does", () => {
    expect(isDraftDirty({ ...base }, base)).toBe(false);
    expect(isDraftDirty({ ...base, nickname: " Nova " }, base)).toBe(false);
    expect(isDraftDirty({ ...base, roleCodes: ["RIFLER", "ENTRY"] }, base)).toBe(false);
    expect(isDraftDirty(makePrimaryGoal(base, "AIM_MECHANICS"), base)).toBe(true);
    expect(isDraftDirty({ ...base, primaryRole: "ENTRY" }, base)).toBe(true);
    expect(isDraftDirty(toggleRole(toggleRole(base, "IGL"), "IGL"), base)).toBe(false);
  });

  it("the main role never outlives the role; a single role is the main one", () => {
    const less = toggleRole(base, "RIFLER");
    expect(less).toMatchObject({ roleCodes: ["ENTRY"], primaryRole: "ENTRY" });
    expect(toggleRole(less, "ENTRY")).toMatchObject({ roleCodes: [], primaryRole: null });
    const many = toggleRole(base, "IGL");
    expect(toggleRole(many, "RIFLER").primaryRole).toBeNull();
  });

  it("sends the first goal as the main one and only codes", () => {
    const input = draftToInput(toggleGoal(base, "CLIMB_RATING"));
    expect(input).toMatchObject({
      goalCodes: ["AIM_MECHANICS"],
      primaryGoalCode: "AIM_MECHANICS",
      primaryRoleCode: "RIFLER",
    });
  });
});

describe("main role on the server", () => {
  it("counts only while it is one of the declared roles", () => {
    expect(resolvePrimaryRole(["ENTRY", "IGL"], "IGL")).toBe("IGL");
    expect(resolvePrimaryRole(["ENTRY"], "IGL")).toBeNull();
    expect(resolvePrimaryRole([], null)).toBeNull();
  });
  it("is validated by code, written after the transaction and only on the caller's own row", () => {
    const f = read("src/lib/profile.functions.ts");
    expect(f).toContain("primaryRoleCode: z.enum(TEAM_ROLE_CODES).nullable().optional()");
    const save = f.slice(f.indexOf("export const savePlayerProfile"));
    expect(save.indexOf('rpc("save_player_profile"')).toBeLessThan(
      save.indexOf(".update({ role })"),
    );
    expect(save).toMatch(
      /\.update\(\{ role \}\)\s*\.eq\("id", current\.id\)\s*\.eq\("user_id", userId\)/,
    );
  });
});

describe("honest states", () => {
  const verification = evaluateVerification({}, []);
  it("a new player sees what is missing, never an invented value or a verified badge", () => {
    const h = html(
      <PlayerSummary
        profile={{
          ...PROFILE,
          mainPlatform: null,
          currentLevel: null,
          experience: null,
          roleCodes: [],
          primaryRoleCode: null,
        }}
        team={null}
        verification={verification}
      />,
    );
    expect(h.match(/Não informado/g)).toHaveLength(4);
    expect(h).toContain("Sem time");
    expect(h).toContain("Ainda não verificado · 0%");
    expect(h).not.toContain("Perfil verificado");
  });
  it("the goal card has no progress number", () => {
    const h = html(<PrimaryGoalCard goalCodes={["CLIMB_RATING", "CONSISTENCY"]} />);
    expect(h).toContain("Subir de nível/rating");
    expect(h).toContain("Ganhar consistência");
    expect(h).not.toMatch(/\d+\s?%|progressbar/);
    expect(html(<PrimaryGoalCard goalCodes={[]} />)).toContain("ainda não escolheu um objetivo");
  });
  it("without map data the background varies by player, is stable and is never named", () => {
    const maps = new Set(Array.from({ length: 40 }, (_, i) => heroFallbackMap(`player-${i}`)));
    expect(maps.size).toBeGreaterThan(3);
    for (const m of maps) expect(mapAssets(m), m).toBeTruthy();
    expect(heroFallbackMap("a1")).toBe(heroFallbackMap("a1"));
  });
  it("account actions follow the real state; a declared link is only managed", () => {
    expect(accountActionKey("STEAM", "NOT_LINKED", false)).toBe("pf2.accounts.connect");
    expect(accountActionKey("FACEIT", "ERROR", false)).toBe("pf2.accounts.resolve");
    expect(accountActionKey("FACEIT", "SYNCED", false)).toBe("pf2.accounts.manage");
    expect(accountActionKey("GAMERS_CLUB", "NOT_LINKED", false)).toBe("pf2.accounts.addLink");
    expect(accountActionKey("GAMERS_CLUB", "NOT_LINKED", true)).toBe("pf2.accounts.manage");
  });
  it("each account button has its target on the connections page", () => {
    const page = read("src/routes/_authenticated/connected-accounts.tsx");
    expect(page).toContain("id={`${id}-section`}");
    for (const id of ["steam", "faceit", "gamersclub"]) {
      expect(page).toContain(`<Section id="${id}"`);
      expect(read("src/components/profile/IdentitiesCard.tsx")).toContain(`"${id}-section"`);
    }
  });
});

describe("save bar", () => {
  it("nothing fixed covers it: dock, Coach button and install invite give way", () => {
    const css = read("src/styles.css");
    expect(css).toMatch(
      /body:has\(\[data-save-bar-floating\]\)\s*:is\(\[data-setup-dock\], \[data-coach-fab\], \[data-pwa-invite\]\)\s*\{\s*display: none;/,
    );
    expect(read("src/components/profile/CompetitiveIdentityForm.tsx")).toContain(
      '"data-save-bar-floating": ""',
    );
    for (const [file, mark] of [
      ["src/components/onboarding/SetupDock.tsx", "data-setup-dock"],
      ["src/components/coach/CoachFab.tsx", "data-coach-fab"],
      ["src/components/pwa/InstallApp.tsx", "data-pwa-invite"],
    ] as const)
      expect(read(file)).toContain(mark);
  });
});

describe("what other people see", () => {
  it("the public identity whitelist is the one the privacy area describes", () => {
    const src = read("src/lib/publicProfile/publicProfile.ts");
    const body = /export interface PublicIdentityInput \{([\s\S]*?)\n\}/.exec(src)?.[1] ?? "";
    const fields = [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
    // A new public field must be described to the player before it ships.
    expect(fields).toEqual([
      "publicId",
      "nickname",
      "country",
      "platform",
      "role",
      "team",
      "avatarUrl",
      "connected",
    ]);
    const top = /export interface PublicProfile \{([\s\S]*?)\n\}/.exec(src)?.[1] ?? "";
    expect([...top.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1])).toEqual([
      "version",
      "identity",
      "score",
      "dna",
      "maps",
      "stats",
      "weapons",
      "recent",
    ]);
    expect(PUBLIC_ITEMS.length).toBe(5);
    expect(PRIVATE_ITEMS.length).toBe(6);
  });
});

describe("five languages", () => {
  it("every pf2 text exists in all locales, with the same placeholders, and is translated", () => {
    const keys = Object.keys(dict("pt-BR")).filter((k) => k.startsWith("pf2."));
    expect(keys.length).toBeGreaterThan(85);
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const l of LOCALES)
      for (const k of keys) {
        expect(dict(l)[k], `${l} ${k}`).toBeTruthy();
        expect(holes(dict(l)[k]!), `${l} ${k}`).toEqual(holes(dict("pt-BR")[k]!));
      }
    for (const l of ["en", "fr"] as const) {
      const same = keys.filter((k) => dict(l)[k] === dict("pt-BR")[k]);
      expect(same, l).toEqual(["pf2.id.title"]);
    }
  });
  it("every role and goal has an icon", () => {
    for (const c of TEAM_ROLE_CODES) expect(ROLE_ICON[c], c).toBeTruthy();
    for (const c of GOAL_CODES) expect(GOAL_ICON[c], c).toBeTruthy();
  });
  it("the summary renders in each language", () => {
    for (const l of LOCALES)
      expect(html(<PrimaryGoalCard goalCodes={["CLIMB_RATING"]} />, l)).toContain(
        dict(l)["pf2.goal.title"],
      );
  });
});
