/**
 * Match Importer 1.2.0 — the REAL service worker (extensions/match-importer/background.js) run in a VM
 * against a fake `chrome`: FACEIT download states (in progress → ready → expired; failed; cancelled),
 * what CS2 INSIGHTS pages may see, toolbar badge/title per tab, the CS2 INSIGHTS language relay, CDN errors.
 * Plus the pure page classifier and the 5-language texts shared with the popup.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const EXT = join(process.cwd(), "extensions/match-importer");
const src = (p: string) => readFileSync(join(EXT, p), "utf8");

type Listener = (...a: unknown[]) => unknown;
interface Item {
  id: number;
  url: string;
  finalUrl?: string;
  filename?: string;
  totalBytes?: number;
  state: "in_progress" | "complete" | "interrupted";
  error?: string;
}

function boot() {
  let now = Date.UTC(2026, 11, 10, 12, 0, 0);
  const session: Record<string, unknown> = {};
  const items = new Map<number, Item>();
  const listeners: Record<string, Listener[]> = {};
  const on = (name: string) => ({
    addListener: (fn: Listener) => (listeners[name] ??= []).push(fn),
  });
  const badge: { global: Record<string, unknown>; tab: Record<number, Record<string, unknown>> } = {
    global: {},
    tab: {},
  };
  const set = (key: string) => (d: { tabId?: number } & Record<string, unknown>) => {
    const { tabId, ...rest } = d;
    if (typeof tabId === "number") Object.assign((badge.tab[tabId] ??= {}), { [key]: rest });
    else Object.assign(badge.global, { [key]: rest });
    return Promise.resolve();
  };
  const tabs = new Map<number, string>();
  const chrome = {
    runtime: {
      id: "ext",
      getManifest: () => JSON.parse(src("manifest.json")),
      onMessage: on("message"),
      onConnect: on("connect"),
      onInstalled: on("installed"),
      lastError: undefined,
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
    downloads: {
      onCreated: on("dlCreated"),
      onChanged: on("dlChanged"),
      search: (q: { id: number }, cb: (r: Item[]) => void) =>
        cb(items.has(q.id) ? [{ ...items.get(q.id)! }] : []),
    },
    action: {
      setBadgeText: set("text"),
      setBadgeBackgroundColor: set("color"),
      setTitle: set("title"),
    },
    tabs: {
      onUpdated: on("tabUpdated"),
      onActivated: on("tabActivated"),
      onRemoved: on("tabRemoved"),
      query: (_q: unknown, cb: (t: Array<{ id: number; url?: string }>) => void) =>
        cb([...tabs].map(([id, url]) => ({ id, url }))),
      get: (id: number, cb: (t: { id: number; url?: string | undefined }) => void) =>
        cb({ id, url: tabs.get(id) }),
    },
    i18n: { getUILanguage: () => "en-US" },
  };
  const ctx: Record<string, unknown> = {
    chrome,
    console,
    URL,
    JSON,
    Promise,
    crypto: { randomUUID: () => `offer-${Math.random().toString(16).slice(2, 10)}` },
    AbortController,
    TextEncoder,
    btoa,
    atob,
    // the FACEIT CDN answering 404 (signed link gone)
    fetch: async (url: string) => ({
      url,
      status: 404,
      ok: false,
      body: null,
      headers: new Headers(),
    }),
  };
  ctx["self"] = ctx;
  ctx["globalThis"] = ctx;
  ctx["Date"] = class extends Date {
    constructor(...a: unknown[]) {
      super(...((a.length ? a : [now]) as [number]));
    }
    static override now() {
      return now;
    }
  };
  ctx["importScripts"] = (...files: string[]) => {
    for (const f of files) vm.runInContext(src(f), ctx as vm.Context, { filename: f });
  };
  vm.createContext(ctx);
  vm.runInContext(src("background.js"), ctx as vm.Context, { filename: "background.js" });

  const settle = () => new Promise((r) => setTimeout(r, 5));
  const fire = async (name: string, ...a: unknown[]) => {
    for (const fn of listeners[name] ?? []) fn(...a);
    await settle();
    await settle();
  };
  const ask = (msg: unknown, sender: unknown) =>
    new Promise<Record<string, unknown>>((resolve) => {
      let sync = true;
      for (const fn of listeners["message"] ?? []) {
        const keep = fn(msg, sender, (r: Record<string, unknown>) => resolve(r));
        if (keep === true) sync = false;
      }
      void sync;
    });
  const CS2PRO = { id: "ext", url: "https://gamepro.network/upload", tab: { id: 9 } };
  const offers = () => (session["faceitOffers"] ?? []) as Array<Record<string, unknown>>;
  return {
    items,
    tabs,
    badge,
    fire,
    ask,
    CS2PRO,
    offers,
    session,
    listeners,
    advance: (ms: number) => (now += ms),
  };
}

const CDN = "https://demos-eu-central-1.faceit-cdn.net/cs2/1-abc-1-1.dem.zst";

describe("FACEIT download states (real background.js)", () => {
  it("in progress → ready (offered to CS2 INSIGHTS) → expired after 15 min (no longer offered)", async () => {
    const b = boot();
    b.items.set(7, { id: 7, url: CDN, filename: "C:\\dl\\1-abc.dem.zst", state: "in_progress" });
    await b.fire("dlCreated", { ...b.items.get(7) });
    expect(b.offers()).toHaveLength(1);
    expect(b.offers()[0]!["state"]).toBe("in_progress");
    expect(b.badge.global["text"]).toEqual({ text: "…" });
    expect((await b.ask({ op: "faceitOffers" }, b.CS2PRO))["offers"]).toEqual([]);

    b.items.set(7, { ...b.items.get(7)!, state: "complete", totalBytes: 2048 });
    await b.fire("dlChanged", { id: 7, state: { current: "complete" } });
    expect(b.offers()[0]!["state"]).toBe("complete");
    expect(b.badge.global["text"]).toEqual({ text: "1" });
    expect(b.badge.global["color"]).toEqual({ color: "#b4f25b" });
    const seen = (await b.ask({ op: "faceitOffers" }, b.CS2PRO))["offers"] as Array<
      Record<string, unknown>
    >;
    // pages never see the CDN URL or the download id
    expect(Object.keys(seen[0]!).sort()).toEqual(["at", "fileName", "offerId", "size"]);
    expect(seen[0]!["fileName"]).toBe("1-abc.dem.zst");

    b.advance(15 * 60 * 1000);
    expect((await b.ask({ op: "faceitOffers" }, b.CS2PRO))["offers"]).toEqual([]);
    expect(b.offers()[0]!["state"]).toBe("expired"); // kept for the popup to explain
    b.advance(60 * 60 * 1000);
    await b.ask({ op: "faceitOffers" }, b.CS2PRO);
    expect(b.offers()).toEqual([]);
  });

  it("an interrupted download is 'failed'; a cancelled one is forgotten; one offer per download", async () => {
    const b = boot();
    b.items.set(1, { id: 1, url: CDN, state: "in_progress" });
    await b.fire("dlCreated", { ...b.items.get(1) });
    await b.fire("dlChanged", { id: 1, filename: { current: "x" } });
    expect(b.offers()).toHaveLength(1);
    b.items.set(1, { ...b.items.get(1)!, state: "interrupted", error: "NETWORK_FAILED" });
    await b.fire("dlChanged", { id: 1, state: { current: "interrupted" } });
    expect(b.offers()[0]!["state"]).toBe("failed");

    b.items.set(2, { id: 2, url: CDN, state: "in_progress" });
    await b.fire("dlCreated", { ...b.items.get(2) });
    b.items.set(2, { ...b.items.get(2)!, state: "interrupted", error: "USER_CANCELED" });
    await b.fire("dlChanged", { id: 2, state: { current: "interrupted" } });
    expect(b.offers().map((o) => o["downloadId"])).toEqual([1]);
  });

  it("ignores every download that is not a FACEIT demo file", async () => {
    const b = boot();
    for (const [id, url] of [
      [3, "https://www.faceit.com/api/download/demo"],
      [4, "https://evil.example/x.dem"],
      [5, "https://demos.faceit-cdn.net/notes.txt"],
    ] as const) {
      b.items.set(id, { id, url, state: "complete" });
      await b.fire("dlCreated", { ...b.items.get(id) });
    }
    expect(b.offers()).toEqual([]);
  });

  it("CDN 404 while streaming marks the offer expired and answers FACEIT_OFFER_EXPIRED", async () => {
    const b = boot();
    b.items.set(8, { id: 8, url: CDN, state: "complete" });
    await b.fire("dlCreated", { ...b.items.get(8) });
    const offerId = b.offers()[0]!["offerId"] as string;
    const sent: unknown[] = [];
    const port = {
      name: "file",
      sender: b.CS2PRO,
      postMessage: (m: unknown) => sent.push(m),
      disconnect: () => undefined,
      onDisconnect: { addListener: () => undefined },
      onMessage: {
        addListener: (fn: Listener) => setTimeout(() => fn({ offerId }), 0),
      },
    };
    for (const fn of b.listeners["connect"] ?? []) fn(port);
    await new Promise((r) => setTimeout(r, 30));
    expect(sent).toEqual([{ type: "error", code: "FACEIT_OFFER_EXPIRED" }]);
    expect(b.offers()[0]!["state"]).toBe("expired");
  });
});

describe("toolbar badge and title per tab", () => {
  it("✓ on a compatible page, platform title elsewhere, global FACEIT badge kept on other sites", async () => {
    const b = boot();
    await b.fire(
      "tabUpdated",
      11,
      { url: "https://steamcommunity.com/my/gcpd/730?tab=matchhistorypremier" },
      {},
    );
    expect(b.badge.tab[11]!["text"]).toEqual({ text: "✓" });
    expect(b.badge.tab[11]!["title"]).toEqual({ title: "Steam: matches area found" });
    // SPA route change on the same tab
    await b.fire("tabUpdated", 11, { url: "https://steamcommunity.com/id/someone" }, {});
    expect(b.badge.tab[11]!["text"]).toEqual({ text: null });
    expect(b.badge.tab[11]!["title"]).toEqual({ title: "Steam: open the matches page" });
    await b.fire("tabUpdated", 12, { url: "https://gamepro.network/dashboard" }, {});
    expect(b.badge.tab[12]!["title"]).toEqual({ title: "CS2 INSIGHTS: extension active" });
    // CS2 INSIGHTS tabs: the worker gets no URL; the content script (CS2 INSIGHTS only) announces the page
    await b.ask({ op: "here" }, { ...b.CS2PRO, tab: { id: 14 } });
    await new Promise((r) => setTimeout(r, 10));
    expect(b.badge.tab[14]!["title"]).toEqual({ title: "CS2 INSIGHTS: extension active" });
    // the tab's own URL-less "complete" event arriving later must not undo it…
    await b.fire("tabUpdated", 14, { status: "complete" }, {});
    expect(b.badge.tab[14]!["title"]).toEqual({ title: "CS2 INSIGHTS: extension active" });
    // …until the tab navigates away (to a site the worker can't see either)
    await b.fire("tabUpdated", 14, { status: "loading" }, {});
    await b.fire("tabUpdated", 14, { status: "complete" }, {});
    expect(b.badge.tab[14]!["title"]).toEqual({ title: "" });
    b.tabs.set(13, "https://example.org/");
    await b.fire("tabActivated", { tabId: 13 });
    expect(b.badge.tab[13]!["text"]).toEqual({ text: null }); // falls back to the global badge
  });

  it("titles follow the CS2 INSIGHTS language relayed by the content script (allowed origins only)", async () => {
    const b = boot();
    expect(await b.ask({ op: "uiLocale", locale: "fr" }, b.CS2PRO)).toEqual({ ok: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(b.session["uiLocale"]).toBe("fr");
    await b.fire("tabUpdated", 5, { url: "https://gamersclub.com.br/my-matches" }, {});
    expect(b.badge.tab[5]!["title"]).toEqual({ title: "Gamers Club : zone des matchs trouvée" });
    // another site cannot set it
    const evil = { id: "ext", url: "https://evil.example/", tab: { id: 1 } };
    await Promise.race([
      b.ask({ op: "uiLocale", locale: "es" }, evil),
      new Promise((r) => setTimeout(r, 20)),
    ]);
    expect(b.session["uiLocale"]).toBe("fr");
    expect(await b.ask({ op: "uiLocale", locale: "de" }, b.CS2PRO)).toEqual({ ok: false });
  });
});

describe("page classifier and texts (shared with the popup)", () => {
  const ctx: Record<string, unknown> = { URL };
  ctx["self"] = ctx;
  vm.createContext(ctx);
  vm.runInContext(src("core/pages.js") + src("core/i18n.js"), ctx as vm.Context);
  const P = ctx["CS2PRO_PAGES"] as {
    classify: (u: string) => { platform: string | null; page: string; matchesUrl: string | null };
    importUrl: (p: string, o?: string) => string;
  };
  const I = ctx["CS2PRO_I18N"] as {
    LOCALES: string[];
    TEXTS: Record<string, Record<string, string>>;
    resolve: (t: string) => string | null;
  };

  it("recognizes each platform, its import area and its official matches page", () => {
    const c = (u: string) => {
      const r = P.classify(u);
      return `${r.platform}:${r.page}`;
    };
    expect(c("https://steamcommunity.com/my/gcpd/730?tab=matchhistorypremier")).toBe(
      "steam:matches",
    );
    expect(c("https://steamcommunity.com/profiles/76561190000000000/gcpd/730/")).toBe(
      "steam:matches",
    );
    expect(c("https://store.steampowered.com/app/730")).toBe("steam:other");
    expect(c("https://gamersclub.com.br/my-matches")).toBe("gamersclub:matches");
    expect(c("https://gamersclub.com.br/lobby/partida/1234")).toBe("gamersclub:matches");
    expect(c("https://gamersclub.com.br/")).toBe("gamersclub:other");
    expect(c("https://www.faceit.com/pt/cs2/room/1-abc")).toBe("faceit:matches");
    expect(c("https://www.faceit.com/en/players/x")).toBe("faceit:other");
    expect(c("https://gamepro.network/upload")).toBe("cs2pro:app");
    // look-alikes and non-https are not platforms
    expect(c("https://steamcommunity.com.evil.example/my/gcpd/730")).toBe("null:none");
    expect(c("http://steamcommunity.com/my/gcpd/730")).toBe("null:none");
    expect(c("chrome://extensions")).toBe("null:none");
    expect(P.classify("https://gamersclub.com.br/x").matchesUrl).toBe(
      "https://gamersclub.com.br/my-matches",
    );
  });

  it("sending always goes to the CS2 INSIGHTS upload page, never anywhere else", () => {
    expect(P.importUrl("faceit", "abc")).toBe(
      "https://gamepro.network/upload?import=faceit&offer=abc",
    );
    expect(P.importUrl("steam")).toBe("https://gamepro.network/upload?import=steam");
  });

  it("5 languages with the same keys and the required pt-BR wording", () => {
    const keys = Object.keys(I.TEXTS["pt-BR"]!).sort();
    for (const l of I.LOCALES) expect(Object.keys(I.TEXTS[l]!).sort(), l).toEqual(keys);
    const pt = I.TEXTS["pt-BR"]!;
    expect(pt["here.steam"]).toBe("Você está na Steam.");
    expect(pt["here.gamersclub"]).toBe("Você está na Gamers Club.");
    expect(pt["here.faceit"]).toBe("Você está na FACEIT.");
    expect(pt["wrongPage"]).toBe(
      "Para importar suas demos, acesse a página de partidas da plataforma.",
    );
    expect(pt["goMatches"]).toBe("Acessar partidas");
    expect(pt["rightPage"]).toBe("Encontramos uma área compatível com importação de demos.");
    expect(pt["readyTitle"]).toBe("Demo pronta para análise.");
    expect(pt["send"]).toBe("Enviar demo para análise");
    expect(pt["faceit.openMatch"]).toBe(
      "Abra uma partida e baixe a demo pelo botão oficial da FACEIT.",
    );
    expect(pt["faceit.waiting"]).toBe("Aguardando a conclusão do download.");
    expect(pt["faceit.ready"]).toBe("Encontramos uma demo pronta.");
    expect(pt["faceit.expired"]).toBe("Esta demo expirou. Baixe novamente na FACEIT.");
    expect(I.resolve("pt")).toBe("pt-BR");
    expect(I.resolve("pt-PT")).toBe("pt-PT");
    expect(I.resolve("fr-CA")).toBe("fr");
    expect(I.resolve("de")).toBeNull();
  });

  it("the popup never uploads, never fetches and only opens CS2 INSIGHTS or official platform pages", () => {
    const popup = src("popup/popup.js");
    // 1.3.0: the popup talks only to the extension's own worker (no fetch, no port, no tab message).
    expect(popup).not.toMatch(/fetch\(|XMLHttpRequest|connect\(|tabs\.sendMessage/);
    expect(popup.match(/chrome\.runtime\.sendMessage\(/g)).toHaveLength(1);
    expect(popup).toMatch(/chrome\.tabs\.create\(\{ url: url \}/);
    const html = src("popup/popup.html");
    expect(html).not.toMatch(/<script[^>]+src="https?:/);
  });
});
