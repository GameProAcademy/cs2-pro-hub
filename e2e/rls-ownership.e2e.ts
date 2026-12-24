/**
 * Match ownership rehearsal: the real app and the real API of a DISPOSABLE local Supabase, once per
 * phase of the RLS proposal (current policies, applied, rolled back, applied again...). Started only by
 * scripts/rls-lab/rehearse.sh; refuses any other target. Synthetic users and matches.
 *
 * Every match carries its number in its id, player keys and nicknames, so `matchesIn(text)` tells which
 * matches a page, a server function answer or a Coach prompt shows. `ALLOWED` is written by hand from the
 * rules; it is not derived from the policies under test.
 */
import { execFileSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { type Browser, type Page, expect, test } from "@playwright/test";

import { matchesIn } from "../scripts/rls-lab/server-preload.mjs";

const PHASE = process.env["RLS_LAB_PHASE"];
const API = process.env["E2E_SUPABASE_URL"] ?? "";
const KEY = process.env["E2E_SUPABASE_PUBLISHABLE_KEY"] ?? "";
const BASE = process.env["E2E_BASE_URL"] ?? "";
test.describe.configure({ mode: "serial" });
test.skip(!PHASE, "runs only from scripts/rls-lab/rehearse.sh");
test.setTimeout(20 * 60_000);

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const ALL = range(1, 25);
type Allowed = {
  events: number[];
  participants: number[];
  players?: number[];
  app: number[];
  lands?: RegExp;
};
/** Signed out: the login page, or already on the way to the GamePro ID sign-in. */
const SIGNED_OUT = /\/(login|reactivate|account-support)|\/auth\/v1\/authorize\?provider=/;
const only = (ids: number[]): Allowed => ({ events: ids, participants: ids, app: ids });
const none = (lands: RegExp): Allowed => ({ events: [], participants: [], app: [], lands });
/** events = round_events, match_rounds; participants = match_participants, and round_players unless `players` says otherwise; app = pages. */
const ALLOWED: Record<string, Allowed> = {
  owner_a: only([1, 2, 3]),
  owner_b: only([4, 5]),
  owner_big: only(range(12, 25)),
  shared: only([1, 4]),
  shared_job: only([2]),
  no_access: only([]),
  staff: { events: ALL, participants: [], app: [] },
  staff_master: { events: ALL, participants: [], app: [] },
  mfa_email_ok: only([8]),
  mfa_totp_ok: only([9]),
  mfa_email_pending: none(/\/mfa/),
  mfa_totp_pending: none(/\/mfa/),
  // 'reactivation' state: the current rule still shows the participants of its own match, nothing else
  inactive_inactivity: {
    ...none(SIGNED_OUT),
    participants: [6],
    players: [],
  },
  inactive_other: none(SIGNED_OUT),
  revoked: none(SIGNED_OUT),
};
const mid = (i: number) => `10000000-0000-4000-8000-0000000${String(i).padStart(5, "0")}`;
const pk = (i: number, k: number) =>
  `9000${String(i).padStart(3, "0")}${String(k).padStart(2, "0")}`;
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

interface Persona {
  id: string;
  email: string;
  password: string;
  totp?: string;
}
interface Session {
  access_token: string;
  [key: string]: unknown;
}
const file = process.env["RLS_LAB_PERSONAS"] ?? "";
const personas = (PHASE ? JSON.parse(readFileSync(file, "utf8")) : {}) as Record<string, Persona>;
const sessions: Record<string, Session> = {};
const result: Record<string, unknown> = { phase: PHASE };
const pages: Record<string, unknown> = {};
result["pages"] = pages;

async function auth(path: string, body: unknown, token?: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${API}/auth/v1/${path}`, {
    method: "POST",
    headers: {
      apikey: KEY,
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`auth ${path}: ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : {}) as Record<string, unknown>;
}
const signIn = async (name: string) =>
  (await auth("token?grant_type=password", {
    email: personas[name]!.email,
    password: personas[name]!.password,
  })) as Session;
const claim = (s: Session, key: string) =>
  (
    JSON.parse(Buffer.from(s.access_token.split(".")[1]!, "base64url").toString()) as Record<
      string,
      string
    >
  )[key]!;

function totpCode(secret: string): string {
  const bits = [...secret.replace(/=+$/, "")]
    .map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"))
    .join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const n = h.readUInt32BE(h[19]! & 15) & 0x7fffffff;
  return String(n % 1_000_000).padStart(6, "0");
}
async function verifyTotp(token: string, factor: string, secret: string): Promise<Session> {
  const c = await auth(`factors/${factor}/challenge`, {}, token);
  return (await auth(
    `factors/${factor}/verify`,
    { challenge_id: c["id"], code: totpCode(secret) },
    token,
  )) as Session;
}

test.beforeAll(async () => {
  expect(new URL(API).hostname, "local Supabase only").toBe("127.0.0.1");
  expect(new URL(BASE).hostname, "local app only").toBe("127.0.0.1");
  for (const name of Object.keys(ALLOWED)) {
    if (!/_(ok|pending)$/.test(name)) sessions[name] = await signIn(name);
  }
  await auth("logout?scope=global", {}, sessions["revoked"]!.access_token);
  sessions["mfa_email_pending"] = await signIn("mfa_email");
  sessions["mfa_email_ok"] = await signIn("mfa_email");
  const ok = sessions["mfa_email_ok"];
  execFileSync("psql", [
    process.env["RLS_LAB_ADMIN_DB"] ?? "",
    "-X",
    "-q",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `insert into public.session_second_factor(session_id, user_id) values ('${claim(ok, "session_id")}','${claim(ok, "sub")}')`,
  ]);
  const totp = personas["mfa_totp"]!;
  const first = await signIn("mfa_totp");
  if (!totp.totp) {
    const f = await auth(
      "factors",
      { factor_type: "totp", friendly_name: "lab" },
      first.access_token,
    );
    totp.totp = `${String(f["id"])}|${(f["totp"] as { secret: string }).secret}`;
    writeFileSync(file, JSON.stringify(personas), { mode: 0o600 });
  }
  const [factor, secret] = totp.totp.split("|") as [string, string];
  sessions["mfa_totp_ok"] = await verifyTotp(first.access_token, factor, secret);
  expect(claim(sessions["mfa_totp_ok"], "aal")).toBe("aal2");
  sessions["mfa_totp_pending"] = await signIn("mfa_totp");
  expect(claim(sessions["mfa_totp_pending"], "aal")).toBe("aal1");
});

test.afterAll(() => {
  if (PHASE) writeFileSync(process.env["RLS_LAB_RESULT"] ?? "", JSON.stringify(result, null, 1));
});

async function rest(name: string, path: string, body?: unknown) {
  const res = await fetch(`${API}/rest/v1/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      apikey: KEY,
      authorization: `Bearer ${sessions[name]!.access_token}`,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, text: await res.text() };
}

test("API: every table and function shows each user exactly the allowed matches", async () => {
  const api: Record<string, unknown> = {};
  result["api"] = api;
  const pairs = ALL.flatMap((i) => [1, 2, 3].map((k) => ({ m: mid(i), k: pk(i, k) })));
  for (const [name, allowed] of Object.entries(ALLOWED)) {
    const seen: Record<string, number[]> = {};
    const status = new Set<number>();
    for (const table of ["round_events", "match_rounds", "round_players", "match_participants"]) {
      seen[table] = [];
      for (const i of ALL) {
        const extra = table === "round_events" ? "&event_type=eq.kill" : "";
        const r = await rest(
          name,
          `${table}?select=match_id&match_id=eq.${mid(i)}${extra}&limit=1`,
        );
        status.add(r.status);
        if (matchesIn(r.text).length) seen[table].push(i);
      }
      const want = /events|rounds/.test(table)
        ? allowed.events
        : table === "round_players"
          ? (allowed.players ?? allowed.participants)
          : allowed.participants;
      expect(seen[table], `${name} ${table}`).toEqual(want);
    }
    const digests: Record<string, string> = {};
    // one match per request: the API cuts every answer at 1,000 rows
    const functions: Array<[string, (i: number) => unknown]> = [
      ["arsenal_usage_rows", (i) => ({ p_pairs: pairs.filter((x) => x.m === mid(i)) })],
      ["arsenal_kill_rows", (i) => ({ p_pairs: pairs.filter((x) => x.m === mid(i)) })],
      ["match_result_inputs", (i) => ({ p_match_ids: [mid(i)], p_player_ids: [] })],
    ];
    for (const [fn, body] of functions) {
      const useful: string[] = [];
      for (const i of ALL) {
        const r = await rest(name, `rpc/${fn}`, body(i));
        status.add(r.status);
        const rows = (r.status === 200 ? JSON.parse(r.text) : []) as Array<Record<string, unknown>>;
        expect(rows.length, "answer not cut by the API").toBeLessThan(1000);
        for (const x of rows)
          if (fn !== "match_result_inputs" || x["rounds"] !== null) useful.push(JSON.stringify(x));
      }
      digests[fn] = sha(useful.sort().join("\n"));
      seen[fn] = matchesIn(useful.join("\n"));
      expect(seen[fn], `${name} ${fn}`).toEqual(allowed.events);
    }
    const direct = await rest(name, "rpc/caller_canonical_match_ids", {});
    expect(direct.status, `${name}: helper not callable`).toBeGreaterThanOrEqual(400);
    api[name] = { seen, digests, status: [...status].sort(), helper: direct.status };
  }
});

interface Captured {
  url: string;
  headers: Record<string, string>;
  shows: number[];
}
const captured = new Map<string, Captured>();

async function open(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext({ locale: "pt-BR", baseURL: BASE });
  const page = await context.newPage();
  // the browser stays in the lab too: no fonts, images or pages from anywhere else
  await context.route(
    (u) => u.hostname !== "127.0.0.1" && u.protocol.startsWith("http"),
    (route) => route.abort(),
  );
  await page.goto("/privacy", { timeout: 180_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    `sb-127-auth-token`,
    JSON.stringify(sessions[name]),
  ] as const);
  return page;
}
async function settle(page: Page, path: string) {
  await page.goto(path, { timeout: 180_000 });
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
}
/** What the page really shows; the address bar and links to the requested id do not count as data. */
const shown = async (page: Page) => matchesIn(await page.locator("body").innerHTML());

test("App: match list, match page, Arsenal and Coach for users with access", async ({
  browser,
}) => {
  for (const [name, allowed] of Object.entries(ALLOWED)) {
    if (allowed.lands) continue;
    const page = await open(browser, name);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
    page.on("response", async (res) => {
      if (!res.url().includes("/_serverFn/") || res.request().method() !== "GET") return;
      const text = await res.text().catch(() => "");
      const headers = await res
        .request()
        .allHeaders()
        .catch(() => null); // the page may be closing
      if (!headers) return;
      const key = `${name} ${res.url()}`;
      captured.set(key, {
        url: res.url(),
        headers,
        shows: matchesIn(text),
      });
    });
    const log: Record<string, unknown> = {};
    pages[name] = log;

    await settle(page, "/matches");
    expect(new URL(page.url()).pathname, `${name} /matches`).toBe("/matches");
    if (allowed.app.length) await expect(page.locator("a[data-room-link]").first()).toBeVisible();
    const listed = await page
      .locator("a[data-room-link]")
      .evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
    log["list"] = [...new Set(listed.flatMap((h) => matchesIn(h)))].sort((a, b) => a - b);
    expect(log["list"], `${name} match list`).toEqual(allowed.app);
    expect(allowed.app, `${name} /matches shows`).toEqual(
      expect.arrayContaining(await shown(page)),
    );

    await settle(page, "/arsenal");
    if (allowed.app.length && name !== "shared_job") {
      await expect(page.locator("[data-arsenal-hero]").first()).toBeVisible({ timeout: 90_000 });
    }
    log["arsenalHero"] = await page.locator("[data-arsenal-hero]").count();
    log["arsenalText"] = sha(await page.locator("main").innerText());
    expect(allowed.app, `${name} /arsenal shows`).toEqual(
      expect.arrayContaining(await shown(page)),
    );

    const own = allowed.app[0];
    if (own) {
      await settle(page, `/matches/${mid(own)}`);
      await expect(page.locator(`[data-room-header]`)).toBeVisible({ timeout: 90_000 });
      log["ownRoom"] = sha(await page.locator("main").innerText());
      expect(allowed.app, `${name} own room shows`).toEqual(
        expect.arrayContaining(await shown(page)),
      );
      await settle(page, `/matches/${mid(own)}?tab=rounds`);
      log["ownRounds"] = await page.locator("[data-round]").count();
    }
    // somebody else's match, by typing its address
    const foreign = ALL.filter((i) => !allowed.app.includes(i)).slice(0, 2);
    for (const i of foreign) {
      for (const tab of ["", "?tab=rounds"]) {
        await settle(page, `/matches/${mid(i)}${tab}`);
        expect(await page.locator("[data-room-header]").count(), `${name} room ${i}`).toBe(0);
        const leaked = (await shown(page)).filter((x) => !allowed.app.includes(x) && x !== i);
        expect(leaked, `${name} room ${i}`).toEqual([]);
        expect(await page.locator("body").innerText()).not.toMatch(/mk\d{3}p\d{2}|9000\d{5}/);
      }
    }
    log["foreignRooms"] = foreign;

    await settle(page, "/coach");
    const box = page.locator("form textarea").last();
    if (await box.isEnabled().catch(() => false)) {
      await box.fill("Com quais armas eu causo mais dano e o que devo treinar?");
      await page
        .getByRole("button", { name: /enviar|send/i })
        .last()
        .click();
      const reply = page.locator('[data-message-role="coach"]').last();
      if (allowed.app.length) {
        await expect(reply).toBeVisible({ timeout: 120_000 });
        log["coach"] = (await reply.innerText()).includes("laboratório") ? "answered" : "other";
        expect(log["coach"], `${name} coach`).toBe("answered");
      } else {
        await page.waitForTimeout(8_000);
        log["coach"] = (await reply.count()) ? "answered without data" : "no answer (no matches)";
      }
    } else log["coach"] = "input disabled";
    expect(allowed.app, `${name} /coach shows`).toEqual(expect.arrayContaining(await shown(page)));
    log["pageErrors"] = errors;
    expect(errors, `${name} page errors`).toEqual([]);
    await page.waitForTimeout(300);
    await page.context().close();
  }
});

test("App: blocked accounts never reach a protected page", async ({ browser }) => {
  for (const [name, allowed] of Object.entries(ALLOWED)) {
    if (!allowed.lands) continue;
    const log: Record<string, string> = {};
    pages[name] = log;
    for (const path of ["/arsenal", "/matches", `/matches/${mid(1)}`, "/coach"]) {
      const page = await open(browser, name);
      await settle(page, path);
      await page.waitForURL(allowed.lands, { timeout: 60_000 }).catch(() => undefined);
      log[path] = new URL(page.url()).pathname;
      expect(page.url(), `${name} ${path}`).toMatch(allowed.lands);
      expect(await page.locator("body").innerText()).not.toMatch(/mk\d{3}p\d{2}|9000\d{5}/);
      await page.context().close();
    }
  }
});

test("Server functions: requests captured from other users never cross accounts", async () => {
  // The app's own requests, sent again with somebody else's token (typed ids, stolen links, IDOR).
  const requests = [...new Map([...captured.values()].map((c) => [c.url, c])).values()];
  expect(requests.length).toBeGreaterThan(20);
  const withData = requests.filter((r) => r.shows.length);
  expect(withData.length).toBeGreaterThan(5);
  let sent = 0;
  let refused = 0;
  let own = 0;
  let empty = 0;
  const blockedWithData: string[] = [];
  const leaks: string[] = [];
  for (const [name, allowed] of Object.entries(ALLOWED)) {
    for (const r of withData) {
      const headers = { ...r.headers, authorization: `Bearer ${sessions[name]!.access_token}` };
      for (const h of Object.keys(headers))
        if (h.startsWith(":") || h === "host") delete (headers as Record<string, string>)[h];
      const res = await fetch(r.url, { headers });
      const text = await res.text();
      sent += 1;
      const asked = matchesIn(decodeURIComponent(r.url));
      const bad = matchesIn(text).filter((i) => !allowed.app.includes(i) && !asked.includes(i));
      const named = /mk(\d{3})p\d{2}|9000(\d{3})\d{2}/g;
      const people = [...text.matchAll(named)]
        .map((m) => Number(m[1] ?? m[2]))
        .filter((i) => !allowed.app.includes(i));
      const data =
        /mk\d{3}p\d{2}|9000\d{5}/.test(text) || matchesIn(text).some((i) => !asked.includes(i));
      if (/Unauthorized|MFA verification required/.test(text)) refused += 1;
      else if (data) own += 1;
      else empty += 1;
      if (allowed.lands && !/Unauthorized|MFA verification required/.test(text))
        blockedWithData.push(`${name} ${res.status} ${text.slice(0, 80)}`);
      if (bad.length || people.length)
        leaks.push(`${name}: ${[...new Set([...bad, ...people])].join(",")} ${r.url.slice(0, 90)}`);
    }
  }
  result["replay"] = { requests: withData.length, sent, refused, own, empty, leaks };
  expect(leaks).toEqual([]);
  expect(blockedWithData, "blocked accounts are refused by the server itself").toEqual([]);
  expect(own, "owners still get their own data").toBeGreaterThan(5);
});
