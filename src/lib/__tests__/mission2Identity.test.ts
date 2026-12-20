import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { AGENT_ART } from "@/lib/cs2/assets";
import {
  isLegacyPublicId,
  normalizePublicId,
  PUBLIC_ID_RE,
} from "@/lib/publicProfile/publicProfile";

const read = (p: string) => readFileSync(resolve(p), "utf8");

describe("Mission 2 — public id (6 characters)", () => {
  it("the public id is the GamePro ID: 6 letters/digits, case kept", () => {
    expect(normalizePublicId(" hyMYI9 ")).toBe("hyMYI9");
    expect(normalizePublicId("A8K2P9")).toBe("A8K2P9");
    expect(PUBLIC_ID_RE.test("hyMYI9")).toBe(true);
    for (const bad of ["A8K2P", "A8K2P99", "A8-K2P9!", "hyM YI9x", "çaK2P9"])
      expect(normalizePublicId(bad), bad).toBeNull();
  });
  it("still recognises old XXXXX-XXXXX links so they can redirect", () => {
    expect(normalizePublicId("v3jpfb8zpf")).toBe("V3JPF-B8ZPF");
    expect(isLegacyPublicId("V3JPF-B8ZPF")).toBe(true);
    expect(isLegacyPublicId("A8K2P9")).toBe(false);
    // The server resolves current ids, older ids (aliases, also upper case) and the legacy format.
    expect(read("src/lib/publicProfile.functions.ts")).toContain(
      'db.rpc("resolve_player_public_id"',
    );
    const sql = read("supabase/migrations/20261220060000_gamepro_id_as_public_id.sql");
    expect(sql).toContain("WHERE a.alias = upper(q.v)");
    expect(sql).toContain("WHERE p.legacy_public_id = upper(q.v)");
  });
  it("the migration keeps old ids, serialises generation and checks the new format", () => {
    const sql = read("supabase/migrations/20261207170000_m2_public_id_six_chars.sql");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("legacy_public_id = public_id");
    expect(sql).toContain("CHECK (public_id ~ '^[2-9A-HJ-NP-Z]{6}$')");
    expect(sql).toContain("FOR _i IN 0..5 LOOP");
  });
});

describe("Mission 2 — automatic sign-in", () => {
  it("resumes a persisted session only after the Auth server validates it", () => {
    const src = read("src/routes/login.tsx");
    expect(src).toContain("supabase.auth.getSession()");
    expect(src).toContain("supabase.auth.getUser()");
    expect(src).toContain('signOut({ scope: "local" })');
    expect(src).toContain("fetchAccountStatus(data.user.id)");
    // never a stored password or a custom token
    expect(src).not.toMatch(/localStorage\.setItem\([^)]*(password|token)/i);
  });
  it("relies on the official Supabase persistence (no second auth layer)", () => {
    const client = read("src/integrations/supabase/client.ts");
    expect(client).toMatch(/persistSession:\s*true/);
    expect(client).toMatch(/autoRefreshToken:\s*true/);
  });
});

describe("Mission 2 — CT vs TR", () => {
  it("uses the new transparent, centred operators asset with a top gradient and a centre split", () => {
    expect(AGENT_ART.operators).toBe("/cs2/agents/operators-v3.webp");
    expect(existsSync(resolve("public", AGENT_ART.operators.slice(1)))).toBe(true);
    expect(existsSync(resolve("public", AGENT_ART.operatorsSmall.slice(1)))).toBe(true);
    // RIFF....WEBPVP8X with the alpha flag (bit 4 of the VP8X flags byte)
    const buf = readFileSync(resolve("public", AGENT_ART.operators.slice(1)));
    expect(buf.subarray(8, 16).toString("latin1")).toBe("WEBPVP8X");
    expect(buf[20]! & 0x10).toBe(0x10);
    const src = read("src/components/xray/SidesFaceoff.tsx");
    expect(src).toContain("data-faceoff-top-gradient");
    expect(src).toContain("var(--side-ct)_50%,oklch(0.74_0.17_60)_50%");
  });
});
