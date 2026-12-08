import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { EMAIL_LOCALES } from "@/lib/email/email.locale";
import { renderTeamInviteEmail, TEAM_INVITE_COPY } from "@/lib/email/team.templates";
import { inviteUrl } from "@/lib/team/teamInvites.functions";

const MIGRATION = readFileSync("supabase/migrations/20261208120000_team_t2_invites.sql", "utf8");
const FNS = readFileSync("src/lib/team/teamInvites.functions.ts", "utf8");

describe("Times T2 — invites", () => {
  it("stores only hashes: no plain token or e-mail column, token hash not readable by clients", () => {
    expect(MIGRATION).toMatch(
      /token_hash text NULL UNIQUE CHECK \(token_hash IS NULL OR token_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/,
    );
    expect(MIGRATION).not.toMatch(/\btarget_email text\b/);
    expect(MIGRATION).toContain("REVOKE SELECT ON public.team_invites FROM authenticated;");
    expect(MIGRATION).not.toMatch(/GRANT SELECT \([^)]*token_hash/);
    expect(MIGRATION).not.toMatch(/GRANT[^;]*TO\s+anon/i);
  });

  it("generates the token on the server and sends only its sha256 to the database", () => {
    expect(FNS).toContain("crypto.getRandomValues(new Uint8Array(32))");
    expect(FNS).toMatch(/_token_hash: await sha256Hex\(token\)/);
    expect(FNS).toMatch(/_email_hash: await sha256Hex\(data\.email\)/);
    expect(FNS).not.toMatch(/_email:\s*data\.email/);
  });

  it("calls only RPCs defined in T1/T2 (plus notification_ingest)", () => {
    const t1 = readFileSync("supabase/migrations/20261208100000_team_t1_foundation.sql", "utf8");
    for (const m of FNS.matchAll(/\.rpc\("([a-z_]+)"/g)) {
      const name = m[1]!;
      if (name === "notification_ingest") continue;
      expect(MIGRATION + t1, name).toContain(`FUNCTION public.${name}(`);
    }
  });

  it("builds invite URLs on the production origin", () => {
    expect(inviteUrl("x".repeat(43))).toBe(`https://gamepro.network/team/invite/${"x".repeat(43)}`);
  });

  it("has the invite e-mail in five locales with the team and link", () => {
    for (const locale of EMAIL_LOCALES) {
      for (const v of Object.values(TEAM_INVITE_COPY[locale]))
        expect(v.trim().length).toBeGreaterThan(0);
      const mail = renderTeamInviteEmail({
        locale,
        teamName: "Game Pro Academy",
        inviterName: "Owner",
        role: "player",
        link: "https://gamepro.network/team/invite/abc",
      });
      expect(mail.subject).toContain("Game Pro Academy");
      expect(mail.text).toContain("https://gamepro.network/team/invite/abc");
    }
  });
});
