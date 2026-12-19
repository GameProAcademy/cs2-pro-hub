import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { trustedClientIp } from "@/lib/account/clientIp.server";
import { LIFECYCLE_EMAIL_COPY, renderLifecycleEmail } from "@/lib/email/accountLifecycle.templates";

const read = (p: string) => readFileSync(p, "utf8");
const MIG = read("supabase/migrations/20261209110000_account_lifecycle.sql");

describe("Missão 3 · F2 — IP is server-derived from the trusted proxy header only", () => {
  it("reads cf-connecting-ip and nothing else", () => {
    expect(trustedClientIp(new Headers({ "cf-connecting-ip": "203.0.113.9" }))).toBe("203.0.113.9");
    expect(trustedClientIp(new Headers({ "cf-connecting-ip": "2001:db8::1" }))).toBe("2001:db8::1");
    expect(trustedClientIp(new Headers({ "x-forwarded-for": "1.2.3.4" }))).toBeNull();
    expect(trustedClientIp(new Headers({ "x-real-ip": "1.2.3.4" }))).toBeNull();
    expect(trustedClientIp(new Headers({ "cf-connecting-ip": "<script>" }))).toBeNull();
    expect(trustedClientIp(null)).toBeNull();
  });
  it("IP: service-only table, admin view audited, 180-day retention", () => {
    expect(MIG).toContain("REVOKE ALL ON public.account_network FROM PUBLIC, anon, authenticated");
    expect(MIG).toContain("'account_network_viewed'");
    expect(MIG).toContain("interval '180 days'");
  });
});

describe("Missão 3 · F2 — bans", () => {
  it("hashes only, IP bans expire within 30 days, revocation and audit", () => {
    expect(MIG).toContain("extensions.digest('cs2pro-ban:'");
    expect(MIG).toContain(
      "CHECK (kind <> 'ip' OR (expires_at IS NOT NULL AND expires_at <= created_at + interval '30 days'))",
    );
    expect(MIG).toContain("'account_banned'");
    expect(MIG).toContain("'account_ban_revoked'");
  });
  it("sign-in check never reveals which indicator matched", () => {
    const fns = read("src/lib/account/accountLifecycle.functions.ts");
    expect(fns).toContain('return { verdict: "blocked" };');
    expect(fns).not.toMatch(/email_hash|ip_hash|kind:/);
    // GamePro ID sign-in: a refused or inactive account goes back to /login with a generic message.
    expect(read("src/routes/auth/gamepro.tsx")).toContain(
      'if (next.kind === "inactive") return back("failed");',
    );
    expect(fns).toContain("ban_duration: BAN_FOREVER");
  });
});

describe("Missão 3 · F2 — inactivity, reactivation, deletion", () => {
  it("warning a week before, deactivation at 30 days only after a warning; admins excluded", () => {
    expect(MIG).toContain("now() - interval '23 days'");
    expect(MIG).toContain("l.inactivity_warned_at < now() - interval '6 days'");
    expect(MIG).toContain("p.role::text NOT IN ('admin', 'admin_master')");
  });
  it("lifecycle e-mails in the five locales", () => {
    for (const ev of ["inactivity_warning", "inactivity_deactivated"] as const)
      for (const l of ["pt-BR", "pt-PT", "en", "es", "fr"] as const) {
        const c = LIFECYCLE_EMAIL_COPY[ev][l];
        expect(c.subject && c.body && c.cta, `${ev} ${l}`).toBeTruthy();
      }
    const r = renderLifecycleEmail({
      event: "inactivity_deactivated",
      locale: "pt-BR",
      name: "Ana",
      link: "https://gamepro.network/login",
    });
    expect(r.text).toContain("envie uma demo nova");
  });
  it("reactivation only by a new valid processed demo of the account (server)", () => {
    expect(MIG).toContain("j.status::text = 'processed' AND j.created_at > _l.deactivated_at");
    expect(MIG).toContain("_l.deactivation_reason IS DISTINCT FROM 'inactivity'");
    expect(read("src/routes/reactivate.tsx")).toContain("reactivateMyAccount()");
  });
  it("deletion: inactive only, no self, typed confirmation, idempotent async job, shared matches kept", () => {
    expect(MIG).toContain("'ADMIN_SELF_DELETE'");
    expect(MIG).toContain("'ADMIN_CONFIRMATION_MISMATCH'");
    expect(MIG).toContain("WHERE state IN ('pending', 'running')");
    expect(MIG).toContain("UPDATE public.matches m SET player_id = NULL");
    expect(MIG).toContain("array_append(_blockers, 'NOT_INACTIVE')");
    expect(read("src/lib/account/accountDeletion.server.ts")).toContain(
      'removePrefix(db, "demos", userId)',
    );
  });
  it("orange Inativo tag in the admin list", () => {
    expect(read("src/components/admin/UserBadges.tsx")).toContain(
      "border-warning/50 bg-warning/15 text-warning",
    );
  });
});
