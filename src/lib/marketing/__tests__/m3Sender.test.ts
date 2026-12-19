import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { runMarketingSync } from "@/lib/marketing/marketingSync.server";
import { MARKETING_CONSENT_VERSION, notConfiguredProvider } from "@/lib/marketing/provider";
import { createSenderProvider } from "@/lib/marketing/sender.server";

const MIG = readFileSync("supabase/migrations/20261209120000_marketing_consent.sql", "utf8");

function fakeFetch() {
  const calls: Array<{ method: string; url: string; body: unknown; auth: string | null }> = [];
  const f = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({
      method: init.method!,
      url,
      body: init.body ? JSON.parse(String(init.body)) : null,
      auth: new Headers(init.headers).get("Authorization"),
    });
    if (url.endsWith("/groups?limit=100"))
      return new Response(
        JSON.stringify({
          data: [
            { id: "gBR", title: "CS2 INSIGHTS · Português (Brasil)" },
            { id: "gEN", title: "CS2 INSIGHTS · English" },
          ],
        }),
        { status: 200 },
      );
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  });
  return { f: f as unknown as typeof fetch, calls };
}

describe("Missão 3 · F4 — Sender adapter", () => {
  it("no token → not_configured, no call at all", async () => {
    const p = createSenderProvider(undefined);
    expect(p).toBe(notConfiguredProvider);
    expect(await p.subscribe({ email: "a@example.com", firstName: null, locale: "en" })).toEqual({
      ok: false,
      notConfigured: true,
    });
    const db = { rpc: vi.fn() };
    expect(await runMarketingSync(db, p)).toEqual({ state: "not_configured" });
    expect(db.rpc).not.toHaveBeenCalled();
  });
  it("subscribe: language group only, no automation, bearer token", async () => {
    const { f, calls } = fakeFetch();
    const p = createSenderProvider("tok", f);
    expect(
      await p.subscribe({ email: "a@example.com", firstName: "Ana", locale: "pt-BR" }),
    ).toEqual({
      ok: true,
    });
    const post = calls.find((c) => c.method === "POST" && c.url.endsWith("/subscribers"))!;
    expect(post.body).toEqual({
      email: "a@example.com",
      firstname: "Ana",
      groups: ["gBR"],
      trigger_automation: false,
    });
    expect(post.auth).toBe("Bearer tok");
    expect(
      calls.some((c) => c.method === "DELETE" && c.url.endsWith("/subscribers/groups/gEN")),
    ).toBe(true);
    expect(
      calls.every(
        (c) => (c.body as { trigger_automation?: boolean } | null)?.trigger_automation !== true,
      ),
    ).toBe(true);
  });
  it("missing language group → retryable, not silently sent elsewhere", async () => {
    const { f } = fakeFetch();
    const r = await createSenderProvider("tok", f).subscribe({
      email: "a@example.com",
      firstName: null,
      locale: "fr",
    });
    expect(r).toEqual({ ok: false, retryable: true, error: "GROUP_MISSING" });
  });
  it("unsubscribe sets UNSUBSCRIBED; erase deletes", async () => {
    const { f, calls } = fakeFetch();
    const p = createSenderProvider("tok", f);
    await p.unsubscribe("a@example.com");
    await p.erase("a@example.com");
    expect(calls[0]).toMatchObject({
      method: "PATCH",
      body: { subscriber_status: "UNSUBSCRIBED", trigger_automation: false },
    });
    expect(calls[1]).toMatchObject({ method: "DELETE", body: { subscribers: ["a@example.com"] } });
  });
});

describe("Missão 3 · F4 — consent and outbox", () => {
  it("versioned, never defaulted, revocable, events, outbox with dedupe", () => {
    expect(MARKETING_CONSENT_VERSION).toMatch(/^marketing-v\d+-\d{4}-\d{2}-\d{2}$/);
    expect(MIG).toContain("'CONSENT_REQUIRED'");
    expect(MIG).toContain("(_meta->>'marketing_opt_in') = 'true'");
    expect(MIG).toContain("dedupe_key text NOT NULL UNIQUE");
    expect(MIG).toContain("'erase'");
    // Accounts are created at the GamePro ID (2026-12-19): nothing here pre-ticks marketing.
    const reg = readFileSync("src/routes/register.tsx", "utf8");
    expect(reg).not.toContain("marketing_opt_in");
  });
});
