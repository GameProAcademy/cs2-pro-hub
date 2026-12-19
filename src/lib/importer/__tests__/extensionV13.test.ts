/**
 * Match Importer 1.3.0 — direct import through the REAL service worker (background.js + core/*.js)
 * in a VM with a fake `chrome`, and the real content-script relay rules.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const EXT = join(process.cwd(), "extensions/match-importer");
const src = (p: string) => readFileSync(join(EXT, p), "utf8");
type Listener = (...a: unknown[]) => unknown;

function boot() {
  const session: Record<string, unknown> = {};
  const listeners: Record<string, Listener[]> = {};
  const on = (name: string) => ({
    addListener: (fn: Listener) => (listeners[name] ??= []).push(fn),
  });
  const sentToTabs: Array<{ tabId: number; msg: Record<string, unknown> }> = [];
  const created: string[] = [];
  const closedTabs = new Set<number>();
  let uuid = 0;
  const chrome = {
    runtime: {
      id: "ext",
      getManifest: () => JSON.parse(src("manifest.json")),
      onMessage: on("message"),
      onConnect: on("connect"),
      onInstalled: on("installed"),
      lastError: undefined as unknown,
    },
    storage: {
      session: {
        get: async (k: string | string[]) =>
          Object.fromEntries((Array.isArray(k) ? k : [k]).map((x) => [x, session[x]])),
        set: async (o: Record<string, unknown>) => {
          Object.assign(session, JSON.parse(JSON.stringify(o)));
        },
      },
    },
    downloads: { onCreated: on("dlCreated"), onChanged: on("dlChanged"), search: () => undefined },
    action: {
      setBadgeText: async () => undefined,
      setBadgeBackgroundColor: async () => undefined,
      setTitle: async () => undefined,
    },
    tabs: {
      onUpdated: on("tabUpdated"),
      onActivated: on("tabActivated"),
      onRemoved: on("tabRemoved"),
      query: (_q: unknown, cb: (t: unknown[]) => void) => cb([]),
      get: (id: number, cb: (t: unknown) => void) => cb({ id }),
      sendMessage: (tabId: number, msg: Record<string, unknown>, cb: (r: unknown) => void) => {
        if (closedTabs.has(tabId)) {
          chrome.runtime.lastError = { message: "no receiver" };
          cb(undefined);
          chrome.runtime.lastError = undefined;
          return;
        }
        sentToTabs.push({ tabId, msg });
        cb({ ok: true });
      },
      create: (o: { url: string }, cb: () => void) => {
        created.push(o.url);
        cb();
      },
      update: (_id: number, _o: unknown, cb: () => void) => cb(),
    },
    i18n: { getUILanguage: () => "en-US" },
  };
  // Timers are recorded and run by the test (the worker's 8 s "no answer" check).
  const timers: Array<() => void> = [];
  const ctx: Record<string, unknown> = {
    setTimeout: (fn: () => void) => timers.push(fn),
    chrome,
    console,
    URL,
    JSON,
    Promise,
    Set,
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, "0")}` },
    AbortController,
    TextEncoder,
    btoa,
    atob,
    Date,
    fetch: async () => ({ status: 404, ok: false }),
  };
  ctx["self"] = ctx;
  ctx["globalThis"] = ctx;
  ctx["importScripts"] = (...files: string[]) => {
    for (const f of files) vm.runInContext(src(f), ctx as vm.Context, { filename: f });
  };
  vm.createContext(ctx);
  vm.runInContext(src("background.js"), ctx as vm.Context, { filename: "background.js" });
  const settle = async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 2));
  };
  const ask = async (msg: unknown, sender: unknown) => {
    let out: Record<string, unknown> | undefined;
    for (const fn of listeners["message"] ?? [])
      fn(msg, sender, (r: Record<string, unknown>) => (out ??= r));
    await settle();
    return out;
  };
  const POPUP = { id: "ext", url: "chrome-extension://ext/popup/popup.html" };
  const page = (tabId: number, url = "https://gamepro.network/upload") => ({
    id: "ext",
    url,
    tab: { id: tabId },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test inspects stored JSON
  const imports = () => (session["directImports"] ?? []) as Array<Record<string, any>>;
  return {
    ask,
    POPUP,
    page,
    imports,
    session,
    sentToTabs,
    created,
    closedTabs,
    listeners,
    settle,
    ctx,
    runTimers: async () => {
      for (const fn of timers.splice(0)) fn();
      await settle();
    },
  };
}

describe("direct import routing (real background.js)", () => {
  it("validates the selection: platform, 1–3 distinct safe keys", async () => {
    const b = boot();
    for (const bad of [
      { platform: "esea", keys: ["a"] },
      { platform: "steam", keys: [] },
      { platform: "steam", keys: ["1", "2", "3", "4"] },
      { platform: "steam", keys: ["https://x"] },
    ])
      expect(await b.ask({ op: "directStart", ...bad }, b.POPUP)).toMatchObject({
        ok: false,
        code: "INVALID_SELECTION",
      });
    expect(b.imports()).toEqual([]);
  });

  it("with a signed-in CS2 INSIGHTS tab: the selection goes to that tab only, once", async () => {
    const b = boot();
    await b.ask({ op: "appReady" }, b.page(7));
    const r = await b.ask(
      {
        op: "directStart",
        platform: "faceit",
        keys: ["offer-aaaa1111"],
        labels: { "offer-aaaa1111": "x.dem" },
      },
      b.POPUP,
    );
    expect(r).toMatchObject({ ok: true, duplicate: false });
    expect(b.sentToTabs).toHaveLength(1);
    expect(b.sentToTabs[0]).toMatchObject({
      tabId: 7,
      msg: {
        op: "directImport",
        request: { platform: "faceit", keys: ["offer-aaaa1111"], resumed: false },
      },
    });
    // never a URL, cookie or credential in the request
    expect(JSON.stringify(b.sentToTabs[0]!.msg)).not.toMatch(/https?:|cookie|token|password/i);
    // double click on the same selection: the same request, no second dispatch
    const again = await b.ask(
      { op: "directStart", platform: "faceit", keys: ["offer-aaaa1111"] },
      b.POPUP,
    );
    expect(again).toMatchObject({ ok: true, duplicate: true, requestId: r!["requestId"] });
    expect(b.sentToTabs).toHaveLength(1);
    expect(b.imports()).toHaveLength(1);
  });

  it("no signed-in tab: opens CS2 INSIGHTS, waits for the sign-in, then sends it as 'resumed' (page confirms)", async () => {
    const b = boot();
    await b.ask({ op: "here" }, b.page(3, "https://gamepro.network/login")); // a login page is not ready
    await b.ask({ op: "directStart", platform: "steam", keys: ["3000000000000000001"] }, b.POPUP);
    expect(b.sentToTabs).toHaveLength(0);
    expect(b.created).toEqual(["https://gamepro.network/upload"]);
    expect(b.imports()[0]).toMatchObject({ stage: "waiting_login", resumed: true });
    await b.ask({ op: "appReady" }, b.page(3));
    expect(b.sentToTabs[0]).toMatchObject({ tabId: 3, msg: { request: { resumed: true } } });
    expect(b.imports()[0]).toMatchObject({ tabId: 3, stage: "connecting" });
  });

  it("progress only from the tab that got the request; stages never go backwards; summary at the end", async () => {
    const b = boot();
    await b.ask({ op: "appReady" }, b.page(5));
    await b.ask({ op: "appReady" }, b.page(6));
    const r = await b.ask(
      { op: "directStart", platform: "gamersclub", keys: ["111", "222"] },
      b.POPUP,
    );
    const id = r!["requestId"] as string;
    const tab = b.sentToTabs[0]!.tabId;
    const other = tab === 5 ? 6 : 5;
    const ev = (t: number, e: Record<string, unknown>) =>
      b.ask({ op: "directEvent", event: { requestId: id, percent: null, ...e } }, b.page(t));
    await ev(other, {
      key: "111",
      stage: "completed",
      path: "/matches/00000000-0000-4000-8000-000000000999",
    });
    expect(b.imports()[0]!["items"]["111"]).toBeUndefined();
    await ev(tab, { key: "111", stage: "uploading", percent: 40 });
    await ev(tab, { key: "111", stage: "processing" });
    await ev(tab, { key: "111", stage: "uploading", percent: 90 }); // late: ignored
    expect(b.imports()[0]!["items"]["111"]).toMatchObject({ stage: "processing" });
    await ev(tab, {
      key: "111",
      stage: "completed",
      path: "/matches/00000000-0000-4000-8000-000000000999",
    });
    await ev(tab, {
      key: "222",
      stage: "failed",
      code: "NOT_AVAILABLE",
      path: "https://evil.example",
    });
    const op = b.imports()[0]!;
    expect(op["items"]["222"]).toMatchObject({
      stage: "failed",
      code: "NOT_AVAILABLE",
      path: null,
    });
    expect(op["stage"]).toBe("completed");
  });

  it("a tab that does not answer (signed out since) is dropped; CS2 INSIGHTS opens for the sign-in", async () => {
    const b = boot();
    await b.ask({ op: "appReady" }, b.page(8));
    await b.ask({ op: "directStart", platform: "faceit", keys: ["offer-dddd4444"] }, b.POPUP);
    expect(b.sentToTabs).toHaveLength(1); // delivered to the content script, but no page acknowledged
    await b.runTimers();
    expect(b.imports()[0]).toMatchObject({ stage: "waiting_login", resumed: true });
    expect(b.created).toEqual(["https://gamepro.network/upload"]);
    // an acknowledged request is never re-sent
    const b2 = boot();
    await b2.ask({ op: "appReady" }, b2.page(8));
    const r = await b2.ask(
      { op: "directStart", platform: "faceit", keys: ["offer-eeee5555"] },
      b2.POPUP,
    );
    await b2.ask({ op: "directAck", requestId: r!["requestId"] }, b2.page(8));
    await b2.runTimers();
    expect(b2.sentToTabs).toHaveLength(1);
    expect(b2.created).toEqual([]);
  });

  it("cancel: before dispatch it is local; after, it is sent to the tab", async () => {
    const b = boot();
    await b.ask({ op: "directStart", platform: "faceit", keys: ["offer-bbbb2222"] }, b.POPUP); // no tab: waiting
    const id = b.imports()[0]!["requestId"];
    expect(await b.ask({ op: "directCancel", requestId: id }, b.POPUP)).toMatchObject({ ok: true });
    expect(b.imports()[0]!["stage"]).toBe("cancelled");
    await b.ask({ op: "appReady" }, b.page(9));
    expect(b.sentToTabs.filter((s) => s.msg["op"] === "directImport")).toHaveLength(0); // not resurrected
    const r = await b.ask(
      { op: "directStart", platform: "faceit", keys: ["offer-cccc3333"] },
      b.POPUP,
    );
    await b.ask({ op: "directCancel", requestId: r!["requestId"] }, b.POPUP);
    expect(b.sentToTabs.at(-1)).toMatchObject({ tabId: 9, msg: { op: "directCancel" } });
  });

  it("tab closed: items not uploaded fail (APP_TAB_CLOSED); an upload already processing keeps its state", async () => {
    const b = boot();
    await b.ask({ op: "appReady" }, b.page(4));
    const r = await b.ask(
      { op: "directStart", platform: "gamersclub", keys: ["111", "222"] },
      b.POPUP,
    );
    await b.ask(
      { op: "directEvent", event: { requestId: r!["requestId"], key: "111", stage: "processing" } },
      b.page(4),
    );
    for (const fn of b.listeners["tabRemoved"] ?? []) fn(4);
    await b.settle();
    const op = b.imports()[0]!;
    expect(op["items"]["111"]).toMatchObject({ stage: "processing" });
    expect(op["items"]["222"]).toMatchObject({ stage: "failed", code: "APP_TAB_CLOSED" });
  });

  it("listing: asks the signed-in tab, stores only safe fields; without a tab says NEEDS_APP", async () => {
    const b = boot();
    expect(await b.ask({ op: "directList", platform: "steam" }, b.POPUP)).toMatchObject({
      code: "NEEDS_APP",
    });
    await b.ask({ op: "appReady" }, b.page(2));
    const r = await b.ask({ op: "directList", platform: "steam" }, b.POPUP);
    expect(b.sentToTabs.at(-1)).toMatchObject({
      tabId: 2,
      msg: { op: "directList", request: { platform: "steam" } },
    });
    await b.ask(
      {
        op: "directListResult",
        listId: r!["listId"],
        ok: true,
        items: [
          {
            key: "3000000000000000001",
            label: "Mirage",
            at: "2026-12-09T20:00:00Z",
            size: null,
            url: "http://replay/x",
          },
          { key: "../../etc", label: "bad" },
        ],
      },
      b.page(2),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- stored JSON
    const lists = b.session["directLists"] as Record<string, any>;
    expect(lists["steam"]).toMatchObject({ state: "ok" });
    expect(lists["steam"].items).toEqual([
      { key: "3000000000000000001", label: "Mirage", at: "2026-12-09T20:00:00Z", size: null },
    ]);
  });

  it("pages outside CS2 INSIGHTS origins and other extensions are ignored", async () => {
    const b = boot();
    await b.ask({ op: "appReady" }, { id: "ext", url: "https://evil.example/", tab: { id: 1 } });
    await b.ask(
      { op: "appReady" },
      { id: "other-ext", url: "https://gamepro.network/", tab: { id: 1 } },
    );
    expect(await b.ask({ op: "directList", platform: "steam" }, b.POPUP)).toMatchObject({
      code: "NEEDS_APP",
    });
    // a CS2 INSIGHTS page cannot start an import itself (only the popup can)
    await b.ask({ op: "directStart", platform: "faceit", keys: ["offer-aaaa1111"] }, b.page(1));
    expect(b.imports()).toEqual([]);
  });
});

describe("content script relay (1.3.0)", () => {
  const content = src("content.js");
  it("pushes to the page only messages from the extension's own worker, never from a tab", () => {
    expect(content).toContain(
      "if (!sender || sender.id !== chrome.runtime.id || sender.tab) return false;",
    );
    expect(content).toContain('["directImport", "directCancel", "directList"]');
    expect(content).toContain("window.postMessage(push, window.location.origin)");
  });
  it("forwards up only the four page events, same window and origin", () => {
    expect(content).toContain(
      'var DIRECT_UP = ["appReady", "directAck", "directEvent", "directListResult"];',
    );
    expect(content).toMatch(
      /event\.source !== window \|\| event\.origin !== window\.location\.origin/,
    );
  });
});

describe("package and permissions", () => {
  it("version 1.3.1 (1.3.0 + CS2 INSIGHTS name), no new permission or host, five locales", () => {
    const m = JSON.parse(src("manifest.json"));
    expect(m.version).toBe("1.3.1");
    expect(m.permissions).toEqual(["activeTab", "downloads", "storage"]);
    expect(m.host_permissions).toEqual([
      "https://steamcommunity.com/*",
      "https://login.steampowered.com/*",
      "http://*.valve.net/*",
      "https://*.valve.net/*",
      "https://gamersclub.com.br/*",
      "https://demos.gamersclub.com.br/*",
      "https://*.faceit-cdn.net/*",
    ]);
    for (const l of ["en", "pt_BR", "pt_PT", "es", "fr"]) {
      const d = JSON.parse(src(`_locales/${l}/messages.json`));
      expect(d.extDescription.message.length, l).toBeLessThanOrEqual(132);
      expect(d.extDescription.message, l).not.toMatch(/automatic|automátic|automatique/i);
    }
  });
});
