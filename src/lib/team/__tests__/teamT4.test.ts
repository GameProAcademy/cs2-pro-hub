import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validContact } from "@/lib/team/teamManage.functions";
import { SLUG_RE, sniffImage } from "@/lib/team/teamPublic.functions";

const PUB = readFileSync("src/lib/team/teamPublic.functions.ts", "utf8");
const MIG = readFileSync("supabase/migrations/20261208140000_team_t4_public.sql", "utf8");

describe("Times T4 — public profile", () => {
  it("accepts only canonical slugs", () => {
    expect(SLUG_RE.test("veneno-esports")).toBe(true);
    expect(SLUG_RE.test("game-pro-academy-2")).toBe(true);
    for (const bad of ["-x", "a", "Veneno", "a--", "../etc", "x".repeat(49)])
      expect(SLUG_RE.test(bad), bad).toBe(false);
  });

  it("hides unpublished, suspended, archived or blocked teams exactly like unknown slugs", () => {
    expect(PUB).toContain('t.status !== "active" || !t.is_public || t.publish_blocked');
    expect(PUB).toContain('return team ? { state: "OK", team } : { state: "NOT_FOUND" };');
  });

  it("never selects private member data for the public reader", () => {
    const reader = PUB.slice(
      PUB.indexOf("async function loadPublicTeam"),
      PUB.indexOf("export const getPublicTeam"),
    );
    for (const forbidden of ["email", "steam", "user_id: ", "player_id"]) {
      expect(reader.includes(`select("${forbidden}`), forbidden).toBe(false);
    }
    // what is RETURNED for a member: no account id of any kind
    const iface = PUB.slice(
      PUB.indexOf("export interface PublicTeamMember"),
      PUB.indexOf("export interface PublicTeam {"),
    );
    expect(iface).not.toMatch(/userId|playerId|email|steam/i);
    const mapped = reader.slice(reader.indexOf("members: rows.map"));
    expect(mapped).not.toMatch(/\buserId\b|\bemail\b|steam/i);
    // nick only when the member's public profile is on AND he allows the association
    expect(reader).toContain('Boolean(p?.["public_profile"]) && m["show_publicly"] !== false');
  });

  it("checks image type by content and size", () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0]))).toBe("image/png");
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0]))).toBe("image/jpeg");
    expect(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(MIG).toContain("'^' || _team_id::text || '/logo-[0-9]{10,16}\\.(png|jpg|webp)$'");
    expect(MIG).toContain("('team-media', 'team-media', false");
  });

  it("validates official contact links", () => {
    expect(validContact("instagram", "https://instagram.com/veneno")).toBe(true);
    expect(validContact("instagram", "https://evil.com/instagram.com")).toBe(false);
    expect(validContact("website", "http://insecure.gg")).toBe(false);
    expect(validContact("website", "javascript:alert(1)")).toBe(false);
    expect(validContact("discord", "https://discord.gg/abc")).toBe(true);
    expect(validContact("email", "team@example.com")).toBe(true);
    expect(validContact("email", "nope")).toBe(false);
  });
});
