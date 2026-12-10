/**
 * Sender adapter — token validity, HTTP failures, rate limit and idempotent group creation.
 * Never a real call: every answer comes from a fake fetch.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { MARKETING_GROUP_TITLES } from "@/lib/marketing/provider";
import { createSenderProvider } from "@/lib/marketing/sender.server";

type Route = (method: string, url: string, body: unknown) => Response | Promise<Response>;
function fake(route: Route) {
  const calls: Array<{ method: string; url: string; body: unknown }> = [];
  const f = vi.fn(async (url: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method: init.method!, url, body });
    return route(init.method!, url, body);
  });
  return { f: f as unknown as typeof fetch, calls };
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
const TOKEN = "secret-token-value-123";
const contact = { email: "a@example.com", firstName: null, locale: "pt-BR" as const };

describe("token check", () => {
  it("401/403 on the read-only groups call → invalid_token, and nothing is created", async () => {
    for (const status of [401, 403]) {
      const { f, calls } = fake(() => json({ message: "Unauthenticated." }, status));
      const p = createSenderProvider(TOKEN, f);
      expect(await p.health!()).toBe("invalid_token");
      expect(await p.ensureGroups()).toBeNull();
      expect(calls.every((c) => c.method === "GET")).toBe(true);
    }
  });

  it("5xx or a network failure → unreachable (not reported as a bad token)", async () => {
    expect(await createSenderProvider(TOKEN, fake(() => json({}, 503)).f).health!()).toBe(
      "unreachable",
    );
    const boom = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await createSenderProvider(TOKEN, boom).health!()).toBe("unreachable");
  });

  it("200 → ok", async () => {
    expect(await createSenderProvider(TOKEN, fake(() => json({ data: [] })).f).health!()).toBe(
      "ok",
    );
  });
});

describe("group creation is idempotent", () => {
  it("creates only the missing language groups, once", async () => {
    let n = 0;
    const { f, calls } = fake((method, url, body) => {
      if (method === "GET")
        return json({
          data: [
            { id: "gBR", title: MARKETING_GROUP_TITLES["pt-BR"] },
            { id: "gEN", title: MARKETING_GROUP_TITLES.en },
          ],
        });
      if (method === "POST" && url.endsWith("/groups"))
        return json({ data: { id: `new${++n}`, title: (body as { title: string }).title } }, 201);
      return json({}, 404);
    });
    const p = createSenderProvider(TOKEN, f);
    const g = await p.ensureGroups();
    expect(Object.keys(g!).sort()).toEqual(["en", "es", "fr", "pt-BR", "pt-PT"]);
    const posts = calls
      .filter((c) => c.method === "POST")
      .map((c) => (c.body as { title: string }).title);
    expect(posts.sort()).toEqual(
      [
        MARKETING_GROUP_TITLES.es,
        MARKETING_GROUP_TITLES.fr,
        MARKETING_GROUP_TITLES["pt-PT"],
      ].sort(),
    );
    await p.ensureGroups(); // second click: nothing new
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(3);
  });

  it("if the existing groups cannot be listed (transient 5xx), nothing is created", async () => {
    const { f, calls } = fake((method) => (method === "GET" ? json({}, 502) : json({}, 201)));
    expect(await createSenderProvider(TOKEN, f).ensureGroups()).toBeNull();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });
});

describe("sync outcomes", () => {
  const withGroups = (subscribeStatus: number) =>
    fake((method, url) => {
      if (method === "GET")
        return json({ data: [{ id: "gBR", title: MARKETING_GROUP_TITLES["pt-BR"] }] });
      if (url.endsWith("/subscribers")) return json({}, subscribeStatus);
      return json({}, 200);
    });

  it("429 (rate limit) and 5xx are retryable; 4xx validation errors are not", async () => {
    expect(await createSenderProvider(TOKEN, withGroups(429).f).subscribe(contact)).toEqual({
      ok: false,
      retryable: true,
      error: "SUBSCRIBE_HTTP_429",
    });
    expect(await createSenderProvider(TOKEN, withGroups(500).f).subscribe(contact)).toMatchObject({
      retryable: true,
    });
    expect(await createSenderProvider(TOKEN, withGroups(422).f).subscribe(contact)).toEqual({
      ok: false,
      retryable: false,
      error: "SUBSCRIBE_HTTP_422",
    });
  });

  it("with an invalid token a subscribe stays queued (retryable), never 'done'", async () => {
    const r = await createSenderProvider(TOKEN, fake(() => json({}, 401)).f).subscribe(contact);
    expect(r).toMatchObject({ ok: false, retryable: true });
  });

  it("unsubscribe/erase of a contact Sender does not know is a no-op success", async () => {
    const p = createSenderProvider(TOKEN, fake(() => json({}, 404)).f);
    expect(await p.unsubscribe("x@example.com")).toEqual({ ok: true });
    expect(await p.erase("x@example.com")).toEqual({ ok: true });
  });

  it("the token never appears in an outcome or error", async () => {
    const outs = [
      await createSenderProvider(TOKEN, withGroups(429).f).subscribe(contact),
      await createSenderProvider(TOKEN, fake(() => json({}, 401)).f).subscribe(contact),
      await createSenderProvider(TOKEN, fake(() => json({}, 500)).f).unsubscribe("a@example.com"),
    ];
    expect(JSON.stringify(outs)).not.toContain(TOKEN);
  });
});

describe("admin status uses the live check", () => {
  it("a present token is checked before saying 'configured'; failed listing creates nothing", () => {
    const src = readFileSync("src/lib/marketing/marketing.functions.ts", "utf8");
    expect(src).toMatch(/provider\.health\s*\?\s*await provider\.health\(\)/);
    expect(src).toContain('if (!g) return { state: "unreachable" as const };');
    const panel = readFileSync("src/components/admin/MarketingPanel.tsx", "utf8");
    expect(panel).toContain('d.state === "invalid_token"');
    const code = readFileSync("src/lib/marketing/sender.server.ts", "utf8");
    expect(code).not.toMatch(/console\.(log|info|warn|error)/);
  });
});
