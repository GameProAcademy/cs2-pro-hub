import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { TEAM_EMAIL_COMMON, TEAM_EMAIL_COPY, renderTeamEmail } from "@/lib/email/team.templates";
import { EMAIL_LOCALES } from "@/lib/email/email.locale";
import {
  activationRequestSchema,
  createTeamSchema,
  decisionSchema,
  slugPreview,
  teamErrorCode,
  TEAM_CONSENT_VERSION,
} from "@/lib/team/teamCore";
import { teamEn } from "@/i18n/locales/team/en";
import { teamEs } from "@/i18n/locales/team/es";
import { teamFr } from "@/i18n/locales/team/fr";
import { teamPtBR } from "@/i18n/locales/team/pt-BR";
import { teamPtPT } from "@/i18n/locales/team/pt-PT";

const MIGRATION = readFileSync("supabase/migrations/20261208100000_team_t1_foundation.sql", "utf8");

describe("Times T1 — pure definitions", () => {
  it("slug preview mirrors the database slugify", () => {
    expect(slugPreview("Veneno Esports")).toBe("veneno-esports");
    expect(slugPreview("Game Pro Academy")).toBe("game-pro-academy");
    expect(slugPreview("  Vênéno   ÉSPORTS!! ")).toBe("veneno-esports");
  });

  it("maps RPC errors to known codes and never leaks messages", () => {
    expect(teamErrorCode({ message: "TEAM_NAME_TAKEN" })).toBe("TEAM_NAME_TAKEN");
    expect(teamErrorCode({ message: "permission denied for table teams" })).toBe("TEAM_UNKNOWN");
    expect(teamErrorCode(null)).toBe("TEAM_UNKNOWN");
  });

  it("validates activation, creation and decisions", () => {
    const ok = activationRequestSchema.safeParse({
      teamName: "Veneno Esports",
      teamTag: "VNN",
      description: "",
      region: "south_america",
      country: "BR",
      languages: ["pt-BR"],
      competitiveGoal: "competitive",
    });
    expect(ok.success).toBe(true);
    expect(
      activationRequestSchema.safeParse({ ...(ok.success ? ok.data : {}), teamName: "<b>x</b>" })
        .success,
    ).toBe(false);
    expect(
      createTeamSchema.safeParse({
        requestId: "00000000-0000-4000-8000-000000000001",
        name: "Veneno",
        tag: null,
        coachMode: "player",
        sportRoles: ["igl"],
        consentVersion: TEAM_CONSENT_VERSION + 1,
      }).success,
    ).toBe(false);
    expect(
      decisionSchema.safeParse({
        requestId: "00000000-0000-4000-8000-000000000001",
        decision: "reject",
        reason: null,
      }).success,
    ).toBe(false);
  });

  it("keeps the consent version in sync with the database", () => {
    expect(MIGRATION).toContain(`SELECT ${TEAM_CONSENT_VERSION}::smallint`);
  });
});

describe("Times T1 — database boundary (source checks)", () => {
  it("never grants table writes to clients nor anything to anon", () => {
    expect(MIGRATION).not.toMatch(/GRANT\s+(INSERT|UPDATE|DELETE|ALL)[^;]*TO\s+authenticated/i);
    expect(MIGRATION).not.toMatch(/GRANT[^;]*TO\s+anon/i);
    for (const table of [
      "team_feature_requests",
      "teams",
      "team_members",
      "team_roster_history",
      "team_admin_events",
    ]) {
      expect(MIGRATION).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
    }
  });

  it("calls only RPCs defined by the migration", () => {
    const fns = readFileSync("src/lib/team/teamCore.functions.ts", "utf8");
    const called = [...fns.matchAll(/\.rpc\("([a-z_]+)"/g)].map((m) => m[1]);
    for (const name of called) {
      if (name === "is_admin_master") continue;
      expect(MIGRATION).toContain(`FUNCTION public.${name}(`);
    }
  });

  it("uses the service role only on the server", () => {
    const fns = readFileSync("src/lib/team/teamCore.functions.ts", "utf8");
    expect(fns).not.toMatch(/^import[^\n]*client\.server/m);
    const notify = readFileSync("src/lib/team/teamNotify.server.ts", "utf8");
    expect(notify).toContain("SERVER ONLY");
  });
});

describe("Times T1 — e-mails in five locales", () => {
  it("has copy for every event and locale, non-empty", () => {
    for (const [event, byLocale] of Object.entries(TEAM_EMAIL_COPY)) {
      for (const locale of EMAIL_LOCALES) {
        const copy = byLocale[locale];
        expect(copy, `${event}/${locale}`).toBeDefined();
        for (const value of Object.values(copy)) expect(value.trim().length).toBeGreaterThan(0);
      }
    }
    for (const locale of EMAIL_LOCALES) expect(TEAM_EMAIL_COMMON[locale]).toBeDefined();
  });

  it("renders the team, the reason and the link, without addresses or ids", () => {
    const mail = renderTeamEmail({
      event: "team_suspended",
      locale: "fr",
      name: "Joueur",
      teamName: "Veneno Esports",
      reason: "Test",
      link: "https://gamepro.network/team",
    });
    expect(mail.subject).toContain("Équipe suspendue");
    expect(mail.html).toContain("Veneno Esports");
    expect(mail.text).toContain("https://gamepro.network/team");
    expect(mail.html).not.toMatch(/7656119\d{10}/);
  });
});

describe("Times — i18n parity", () => {
  const all = { teamPtBR, teamEn, teamEs, teamFr, teamPtPT };
  const keys = Object.keys(teamPtBR).sort();
  it("same keys, non-empty, same placeholders", () => {
    for (const [name, dict] of Object.entries(all)) {
      expect(Object.keys(dict).sort(), name).toEqual(keys);
      for (const key of keys) {
        const value = (dict as Record<string, string>)[key] ?? "";
        expect(value.trim().length, `${name}.${key}`).toBeGreaterThan(0);
        const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        expect(ph(value), `${name}.${key}`).toEqual(ph((teamPtBR as Record<string, string>)[key]!));
      }
    }
  });
});
