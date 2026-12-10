/**
 * Security Hardening 1.0 — administrative inputs are validated at runtime with strict allowlists.
 * Lovable findings: "Protected fields can be changed when saving a record" (5 paths in
 * admin.functions.ts) and "Any admin can alter the account search filter".
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/security/requireActiveAccount", () => ({ requireActiveAccount: {} }));

const { adminSearchTerm, createPlayerUserInput, listAdminUsersInput, updateAdminUserInput } =
  await import("@/lib/admin.functions");

const SRC = readFileSync(join(process.cwd(), "src/lib/admin.functions.ts"), "utf8");
const ID = "2e895267-a150-4e2f-a163-d9c3b2796830";

describe("protected fields cannot ride along an admin save", () => {
  it("accepts exactly what the user-detail form sends", () => {
    const ok = updateAdminUserInput.parse({
      userId: ID,
      profile: { display_name: "Ana", nickname: null, country: "BR", locale: "pt-BR" },
      player: {
        nickname: "ana",
        main_platform: null,
        current_level: null,
        role: "awp",
        experience: null,
        team: null,
      },
    });
    expect(ok.profile?.display_name).toBe("Ana");
  });

  it.each([
    ["profiles.role", { profile: { role: "admin_master" } }],
    ["profiles.status", { profile: { status: "inactive" } }],
    ["profiles.email", { profile: { email: "x@example.com" } }],
    ["profiles.avatar_url", { profile: { avatar_url: "other/avatar.webp" } }],
    ["profiles.id", { profile: { id: ID } }],
    ["player_profiles.user_id", { player: { user_id: ID } }],
    ["player_profiles.public_id", { player: { public_id: "AAAAAA" } }],
    ["player_profiles.public_profile", { player: { public_profile: true } }],
    ["unknown top-level field", { role: "admin_master" }],
  ])("refuses %s", (_label, extra) => {
    expect(() => updateAdminUserInput.parse({ userId: ID, ...extra })).toThrow();
  });

  it("refuses a malformed user id and an unknown locale", () => {
    expect(() => updateAdminUserInput.parse({ userId: "not-a-uuid" })).toThrow();
    expect(() => updateAdminUserInput.parse({ userId: ID, profile: { locale: "de" } })).toThrow();
  });

  it("account creation accepts only the form's fields", () => {
    expect(
      createPlayerUserInput.parse({
        email: "new@example.com",
        password: "secret1",
        display_name: "",
        nickname: "",
        country: "",
      }).email,
    ).toBe("new@example.com");
    expect(() =>
      createPlayerUserInput.parse({
        email: "new@example.com",
        password: "x",
        role: "admin_master",
      }),
    ).toThrow();
  });

  it("every exported admin function validates at runtime (no type-only validators left)", () => {
    const validators = SRC.match(/\.inputValidator\(\s*\(input:[^)]*\)\s*=>\s*input\s*,?\s*\)/g);
    expect(validators).toBeNull();
    expect(SRC.match(/\.inputValidator\(/g)!.length).toBeGreaterThanOrEqual(8);
  });
});

describe("the admin user search cannot alter the PostgREST filter", () => {
  it.each([
    ["a,role.eq.admin_master", "a role.eq.admin_master"],
    ["x%),status.eq.inactive,(email.ilike.%", "x status.eq.inactive email.ilike."],
    ['"quoted"\\', "quoted"],
    ["ana@example.com", "ana@example.com"],
    ["  Jõão  da   Silva ", "Jõão da Silva"],
  ])("%s → %s", (raw, expected) => {
    expect(adminSearchTerm(raw)).toBe(expected);
  });

  it("keeps no character that the or() grammar uses", () => {
    expect(adminSearchTerm('(),:"\\*%')).toBe("");
    expect(adminSearchTerm("x".repeat(500))).toHaveLength(100);
  });

  it("list parameters are bounded and whitelisted", () => {
    expect(() => listAdminUsersInput.parse({ sort: "password" })).toThrow();
    expect(() => listAdminUsersInput.parse({ pageSize: 10_000 })).toThrow();
    expect(() => listAdminUsersInput.parse({ extra: 1 })).toThrow();
    expect(
      listAdminUsersInput.parse({ search: "", role: "all", status: "all", page: 1 }),
    ).toBeTruthy();
    expect(SRC).toContain("const escaped = adminSearchTerm(data.search);");
  });
});
