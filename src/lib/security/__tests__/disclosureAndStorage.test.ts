/**
 * Security Hardening 1.0 — server side of the disclosure / storage / abuse fixes. The database side is
 * tested with pgTAP (scripts/security/sql-harness/20_disclosure_and_storage.test.sql).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { ownAvatarPath } from "@/lib/security/avatarPath";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const MIGRATION = read("supabase/migrations/20261210121000_security_disclosure_and_storage.sql");

describe("avatars are only signed for their owner", () => {
  it("the only accepted path is <user id>/avatar.webp", () => {
    expect(ownAvatarPath("u1")).toBe("u1/avatar.webp");
  });

  it("public profile and team pages refuse any other path before signing", () => {
    const pub = read("src/lib/publicProfile.functions.ts");
    expect(pub).toContain("avatar === ownAvatarPath(player.user_id)");
    expect(pub).not.toMatch(/\/\^https:\\\/\\\/\/i\.test\(avatar\)/); // external URLs no longer passed through
    const team = read("src/lib/team/teamCore.functions.ts");
    expect(team).toContain("r.avatar_url !== ownAvatarPath(r.id)");
  });

  it("the database constrains avatar_url and binds storage writes to the owner", () => {
    expect(MIGRATION).toContain(
      "CHECK (avatar_url IS NULL OR avatar_url = id::text || '/avatar.webp')",
    );
    for (const p of ["avatars_insert_own", "avatars_update_own", "avatars_delete_own"]) {
      const block = MIGRATION.slice(MIGRATION.indexOf(`CREATE POLICY ${p}`));
      expect(block.slice(0, block.indexOf(";"))).toContain("owner_id = (SELECT auth.uid())::text");
    }
  });
});

describe("team stats are for members only", () => {
  it("a non-member gets TEAM_FORBIDDEN before any service-role read", async () => {
    vi.resetModules();
    const admin = vi.fn();
    vi.doMock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: admin } }));
    vi.doMock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
    const { buildTeamStats } = await import("@/lib/team/teamAnalytics.functions");
    const userDb = {
      rpc: vi.fn(async () => ({ data: false, error: null })),
      from: vi.fn(),
    };
    const r = await buildTeamStats(userDb, "7ea70000-0000-4000-8000-000000000001");
    expect(r).toEqual({ ok: false, error: "TEAM_FORBIDDEN" });
    expect(userDb.rpc).toHaveBeenCalledWith("is_team_member", {
      _team_id: "7ea70000-0000-4000-8000-000000000001",
    });
    expect(userDb.from).not.toHaveBeenCalled();
    expect(admin).not.toHaveBeenCalled();
    vi.doUnmock("@/integrations/supabase/client.server");
    vi.doUnmock("@/integrations/supabase/auth-middleware");
  });
});

describe("FACEIT sign-in start is limited per client", () => {
  it("hashes the address with the same scheme as the IP bans and never keeps it", async () => {
    const { faceitLoginClientHash } = await import("@/lib/faceit/faceit.oauth.server");
    const expected = createHash("sha256")
      .update("cs2pro-ban:faceit-login:203.0.113.7")
      .digest("hex");
    expect(await faceitLoginClientHash(" 203.0.113.7 ")).toBe(expected);
    expect(await faceitLoginClientHash(null)).toBeNull();
  });

  it("counts the caller's own attempts first; the global ceiling is far above normal traffic", async () => {
    const m = await import("@/lib/faceit/faceit.oauth.server");
    expect(m.FACEIT_LOGIN_ATTEMPTS_PER_CLIENT_PER_MINUTE).toBe(10);
    expect(m.FACEIT_LOGIN_ATTEMPTS_PER_MINUTE).toBeGreaterThanOrEqual(600);
    const src = read("src/lib/faceit/faceit.oauth.server.ts");
    expect(src).toContain('await recent().filter("client_hash", "eq", clientHash)');
    expect(src).toContain("client_hash: clientHash,");
    expect(read("src/lib/faceit/faceit.login.server.ts")).toContain(
      "await faceitLoginClientHash(trustedClientIp(request.headers))",
    );
  });
});

describe("public sign-up check reveals nothing about e-mail addresses", () => {
  it("consults only the requester's own address", () => {
    const src = read("src/lib/account/accountLifecycle.functions.ts");
    const pre = src.slice(
      src.indexOf("export const signupPrecheck"),
      src.indexOf("export const getMyReactivationState"),
    );
    expect(pre).toContain('_email: "",');
    expect(pre).not.toContain("_email: data.email");
    // e-mail bans are still enforced at the first sign-in
    expect(src).toContain('admin.rpc("account_block_banned"');
  });
});

describe("e-mail invitation limit has a translated message", () => {
  it("is a known team error code in the 5 locales", () => {
    expect(read("src/lib/team/teamCore.ts")).toContain('"TEAM_INVITE_RATE_LIMITED"');
    for (const l of ["pt-BR", "pt-PT", "en", "es", "fr"])
      expect(read(`src/i18n/locales/team/${l}.ts`)).toContain(
        '"team.err.TEAM_INVITE_RATE_LIMITED"',
      );
    expect(MIGRATION).toContain("RAISE EXCEPTION 'TEAM_INVITE_RATE_LIMITED'");
  });
});
