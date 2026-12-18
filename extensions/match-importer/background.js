/*
 * CS2 PRO — Match Importer · service worker (router).
 *
 * On request from a CS2 PRO page (relayed by content.js) it fetches, with this browser's own sessions,
 * ONLY URLs that an adapter allows (adapters/steam.js, adapters/gamersclub.js), and hands the result
 * back to that page. The CS2 PRO page then validates, hashes and uploads through the normal CS2 PRO
 * upload flow.
 *
 * It never: reads or sends cookies, passwords, Steam Guard or tokens; calls the CS2 PRO API; stores
 * anything on disk; fetches a URL no adapter accepts. FACEIT (adapters/faceit.js): only the
 * player's own completed downloads from FACEIT's demo CDN, re-fetched once without credentials.
 * Since 1.2.0 it also shows, on the toolbar, which platform/page the active tab is (from the tab URL
 * Chrome already gives it — never page content) and the FACEIT download state. It never uploads:
 * sending always happens on the CS2 PRO page.
 * Since 1.3.0 (direct import) the player selects demos in the popup and clicks "Import to CS2 INSIGHTS";
 * this worker hands that selection to an open, signed-in CS2 PRO tab (chrome.tabs.sendMessage →
 * content.js), which runs the import with its own session and reports progress back. No CS2 PRO
 * credential ever reaches the extension; with no signed-in tab, CS2 PRO opens on its login and
 * the page asks the player to confirm once signed in.
 */
importScripts(
  "adapters/steam.js",
  "adapters/gamersclub.js",
  "adapters/faceit.js",
  "core/allowlist.js",
  "core/download.js",
  "core/pages.js",
  "core/i18n.js",
  "core/direct.js",
);
var A = self.CS2PRO_ALLOWLIST;
var D = self.CS2PRO_DOWNLOAD;
var P = self.CS2PRO_PAGES;
var I18N = self.CS2PRO_I18N;
var FACEIT = self.CS2PRO_ADAPTERS.faceit;

/*
 * FACEIT offers (Missão 3 F5, states since 1.2.0). Only a download the PLAYER started whose URL is
 * FACEIT's demo CDN is tracked, in chrome.storage.session (memory only, never on disk, cleared
 * when the browser closes):
 *   in_progress → complete (offered to CS2 PRO for 15 min) → expired (kept 1 h so the popup can say so)
 *   in_progress → failed (download interrupted / CDN error; the popup offers the manual upload)
 * A download the player cancels is forgotten. Pages only ever see {offerId, fileName, size, at} of
 * complete, unexpired offers.
 */
var OFFERS_KEY = "faceitOffers";
var LOCALE_KEY = "uiLocale";
var KEEP_MS = 60 * 60 * 1000;
var MAX_OFFERS = 10;

function offerState(o, now) {
  var st = o.state || "complete"; // 1.1.0 entries had no state: they were complete downloads
  if (st === "complete" && now - o.at >= FACEIT.OFFER_TTL_MS) return "expired";
  return st;
}
async function readOffers() {
  var all = (await chrome.storage.session.get(OFFERS_KEY))[OFFERS_KEY] || [];
  var now = Date.now();
  var kept = all
    .filter(function (o) {
      return now - o.at < KEEP_MS;
    })
    .map(function (o) {
      var st = offerState(o, now);
      return st === o.state ? o : Object.assign({}, o, { state: st });
    });
  if (JSON.stringify(kept) !== JSON.stringify(all))
    await chrome.storage.session.set({ [OFFERS_KEY]: kept });
  return kept;
}
function liveOffers(offers) {
  return offers.filter(function (o) {
    return o.state === "complete";
  });
}
async function writeOffers(offers) {
  await chrome.storage.session.set({ [OFFERS_KEY]: offers.slice(-MAX_OFFERS) });
  refreshGlobalBadge(offers);
}
async function setOfferState(offerId, state) {
  var offers = await readOffers();
  var hit = false;
  offers = offers.map(function (o) {
    if (o.offerId !== offerId) return o;
    hit = true;
    return Object.assign({}, o, { state: state });
  });
  if (hit) await writeOffers(offers);
}
/** Upserts the offer for a Chrome download item (only FACEIT demo CDN files). */
async function trackDownload(item) {
  if (!item) return;
  var url = item.finalUrl || item.url;
  if (!FACEIT.isFaceitDemoUrl(url)) return;
  var offers = await readOffers();
  var i = offers.findIndex(function (o) {
    return o.downloadId === item.id;
  });
  var state =
    item.state === "complete"
      ? "complete"
      : item.state === "interrupted"
        ? item.error === "USER_CANCELED"
          ? null
          : "failed"
        : "in_progress";
  if (state === null) {
    if (i >= 0) offers.splice(i, 1);
    await writeOffers(offers);
    return;
  }
  var name =
    String(item.filename || "")
      .split(/[\\/]/)
      .pop() || "faceit-demo";
  var base = i >= 0 ? offers[i] : { offerId: crypto.randomUUID(), downloadId: item.id };
  var next = Object.assign({}, base, {
    url: url,
    fileName: name.slice(0, 120),
    size: Number(item.totalBytes || item.fileSize || 0),
    // a completed download starts its 15-minute window when it completes
    at: state === "complete" && base.state !== "complete" ? Date.now() : base.at || Date.now(),
    state: state,
  });
  if (i >= 0) offers[i] = next;
  else offers.push(next);
  await writeOffers(offers);
}
if (chrome.downloads) {
  if (chrome.downloads.onCreated) chrome.downloads.onCreated.addListener(trackDownload);
  if (chrome.downloads.onChanged)
    chrome.downloads.onChanged.addListener(function (delta) {
      if (!delta || (!delta.state && !delta.finalUrl && !delta.filename)) return;
      chrome.downloads.search({ id: delta.id }, function (items) {
        if (items && items[0]) trackDownload(items[0]);
      });
    });
}

/* ───────────── toolbar badge + title (per tab where Chrome gives the URL) ───────────── */
var LIME = "#b4f25b";
var AMBER = "#f2b84b";
async function uiTranslator() {
  var stored = (await chrome.storage.session.get(LOCALE_KEY))[LOCALE_KEY];
  var ui = chrome.i18n && chrome.i18n.getUILanguage ? chrome.i18n.getUILanguage() : "en";
  return I18N.translator(I18N.resolve(stored) || I18N.resolve(ui) || "en");
}
function safe(p) {
  if (p && p.catch) p.catch(function () {});
}
async function refreshGlobalBadge(offers) {
  var list = offers || (await readOffers());
  var t = await uiTranslator();
  var ready = liveOffers(list).length;
  var waiting = list.some(function (o) {
    return o.state === "in_progress";
  });
  if (ready) {
    safe(chrome.action.setBadgeBackgroundColor({ color: LIME }));
    safe(chrome.action.setBadgeText({ text: String(Math.min(ready, 9)) }));
    safe(chrome.action.setTitle({ title: t("title.ready") }));
  } else if (waiting) {
    safe(chrome.action.setBadgeBackgroundColor({ color: AMBER }));
    safe(chrome.action.setBadgeText({ text: "…" }));
    safe(chrome.action.setTitle({ title: t("title.waiting") }));
  } else {
    safe(chrome.action.setBadgeText({ text: "" }));
    safe(chrome.action.setTitle({ title: t("title.idle") }));
  }
}
var LABEL = { steam: "Steam", gamersclub: "Gamers Club", faceit: "FACEIT", cs2pro: "CS2 INSIGHTS" };
var tabGen = {};
async function refreshTab(tabId, url) {
  if (typeof tabId !== "number" || tabId < 0) return;
  // Events for one tab can overlap (blank page "complete" vs. the real URL): the last call wins.
  var gen = (tabGen[tabId] = (tabGen[tabId] || 0) + 1);
  var c = P.classify(url);
  var t = await uiTranslator();
  var ready = liveOffers(await readOffers()).length;
  if (gen !== tabGen[tabId]) return;
  if (!c.platform) {
    // back to the global badge/title (FACEIT offers) for this tab
    safe(chrome.action.setBadgeText({ tabId: tabId, text: null }));
    safe(chrome.action.setTitle({ tabId: tabId, title: "" }));
    return;
  }
  if (c.page === "matches" && !ready) {
    safe(chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: LIME }));
    safe(chrome.action.setBadgeText({ tabId: tabId, text: "✓" }));
  } else safe(chrome.action.setBadgeText({ tabId: tabId, text: null }));
  var title =
    c.page === "app"
      ? t("title.app")
      : t(c.page === "matches" ? "title.matches" : "title.other", {
          platform: LABEL[c.platform],
        });
  safe(chrome.action.setTitle({ tabId: tabId, title: title }));
}
/* CS2 PRO tabs announced by the content script ("here"), until their next navigation: Chrome
 * gives no URL for them, and a URL-less event must not undo the announcement. */
var announced = {};
if (chrome.tabs) {
  // SPA route changes (history.pushState) also arrive here as a URL change.
  chrome.tabs.onUpdated.addListener(function (tabId, info, tab) {
    if (info.status === "loading" && !info.url) delete announced[tabId];
    var url = info.url || (tab && tab.url);
    if (!url && announced[tabId]) return;
    if (info.url || info.status === "complete") refreshTab(tabId, url);
  });
  if (chrome.tabs.onRemoved)
    chrome.tabs.onRemoved.addListener(function (tabId) {
      delete tabGen[tabId];
      delete announced[tabId];
    });
  chrome.tabs.onActivated.addListener(function (a) {
    chrome.tabs.get(a.tabId, function (tab) {
      if (chrome.runtime.lastError || !tab) return;
      if (!tab.url && announced[a.tabId]) return;
      refreshTab(a.tabId, tab.url);
    });
  });
}
refreshGlobalBadge();
// Tabs already open when the extension is installed, updated or its worker restarts.
function sweepTabs() {
  if (!chrome.tabs || !chrome.tabs.query) return;
  chrome.tabs.query({}, function (tabs) {
    if (chrome.runtime.lastError || !tabs) return;
    tabs.forEach(function (tab) {
      if (tab.url) refreshTab(tab.id, tab.url);
    });
  });
}
sweepTabs();
if (chrome.runtime.onInstalled) chrome.runtime.onInstalled.addListener(sweepTabs);

var CS2PRO_ORIGINS = [
  "https://gamepro.network",
  "https://www.gamepro.network",
  "https://gameprohub.lovable.app",
];

var DEV_LOCALHOST = (chrome.runtime.getManifest().content_scripts || []).some(function (cs) {
  return (cs.matches || []).some(function (m) {
    return m.indexOf("http://localhost/") === 0;
  });
});

function senderAllowed(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  // The popup (extension page) may ask for status only; pages must be CS2 PRO origins.
  if (!sender.url) return false;
  var origin;
  try {
    origin = new URL(sender.url).origin;
  } catch (e) {
    return false;
  }
  if (CS2PRO_ORIGINS.indexOf(origin) >= 0) return true;
  // Local test harness only: honoured only when the loaded manifest itself injects the content script
  // on localhost (the harness patches its own copy). The published manifest never does.
  return DEV_LOCALHOST && /^http:\/\/localhost(:\d+)?$/.test(origin);
}

async function fetchText(url, adapter) {
  var res = await fetch(url, { credentials: "include", redirect: "follow", cache: "no-store" });
  if (adapter.needsRefresh(res.url) && adapter.refreshUrl) {
    res = await fetch(adapter.refreshUrl(url), {
      credentials: "include",
      redirect: "follow",
      cache: "no-store",
    });
  }
  var finalHost = "";
  try {
    finalHost = new URL(res.url).hostname;
  } catch (e) {
    finalHost = "";
  }
  if (!adapter.isFinalTextHost(finalHost)) return { ok: false, code: "UNEXPECTED_REDIRECT" };
  var text = await res.text();
  if (text.length > 8 * 1024 * 1024) return { ok: false, code: "RESPONSE_TOO_LARGE" };
  if (adapter.sanitize) text = adapter.sanitize(res.url, text);
  return { ok: true, status: res.status, finalUrl: res.url, text: text };
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || typeof msg !== "object") return false;
  if (msg.op === "popupStatus" && sender && sender.id === chrome.runtime.id && !sender.tab) {
    sendResponse({
      ok: true,
      version: chrome.runtime.getManifest().version,
      platforms: Object.keys(self.CS2PRO_ADAPTERS),
    });
    return false;
  }
  if (!senderAllowed(sender)) return false;
  // 1.3.0 direct-import messages are answered by the listener at the end of this file.
  if (["appReady", "directAck", "directEvent", "directListResult"].indexOf(msg.op) >= 0)
    return false;
  if (msg.op === "here") {
    // CS2 PRO tabs: Chrome does not give the worker their URL (no host permission there), so the
    // content script, which only runs on CS2 PRO origins, announces the page.
    if (sender.tab && typeof sender.tab.id === "number") {
      announced[sender.tab.id] = true;
      refreshTab(sender.tab.id, sender.url);
    }
    sendResponse({ ok: true });
    return false;
  }
  if (msg.op === "uiLocale") {
    var loc = I18N.resolve(msg.locale);
    if (loc && I18N.LOCALES.indexOf(String(msg.locale)) >= 0)
      chrome.storage.session.set({ [LOCALE_KEY]: loc }).then(function () {
        refreshGlobalBadge();
        if (sender.tab && typeof sender.tab.id === "number") refreshTab(sender.tab.id, sender.url);
      });
    sendResponse({ ok: Boolean(loc) });
    return false;
  }
  if (msg.op === "hello") {
    sendResponse({
      ok: true,
      version: chrome.runtime.getManifest().version,
      platforms: Object.keys(self.CS2PRO_ADAPTERS),
    });
    return false;
  }
  if (msg.op === "faceitOffers") {
    readOffers().then(
      function (offers) {
        sendResponse({
          ok: true,
          offers: liveOffers(offers).map(function (o) {
            return { offerId: o.offerId, fileName: o.fileName, size: o.size, at: o.at };
          }),
        });
      },
      function () {
        sendResponse({ ok: false, code: "EXTENSION_ERROR" });
      },
    );
    return true;
  }
  if (msg.op === "fetchText") {
    var adapter = A.textAdapter(msg.url);
    if (!adapter) {
      sendResponse({ ok: false, code: "URL_NOT_ALLOWED" });
      return false;
    }
    fetchText(msg.url, adapter).then(sendResponse, function () {
      sendResponse({ ok: false, code: "NETWORK_ERROR" });
    });
    return true;
  }
  sendResponse({ ok: false, code: "UNKNOWN_OP" });
  return false;
});

/** Notes CDN answers on the offer: gone/forbidden → expired; other failures → failed (manual upload). */
var EXPIRED_CODES = ["REPLAY_EXPIRED", "FILE_HTTP_403", "FILE_HTTP_404", "FILE_HTTP_410"];
function faceitPort(port, offerId) {
  return {
    postMessage: function (m) {
      if (m && m.type === "error" && m.code !== "ABORTED") {
        var expired = EXPIRED_CODES.indexOf(m.code) >= 0;
        setOfferState(offerId, expired ? "expired" : "failed");
        if (expired) m = { type: "error", code: "FACEIT_OFFER_EXPIRED" };
      }
      port.postMessage(m);
    },
  };
}

chrome.runtime.onConnect.addListener(function (port) {
  if ((port.name !== "file" && port.name !== "replay") || !senderAllowed(port.sender)) {
    port.disconnect();
    return;
  }
  var controller = new AbortController();
  port.onDisconnect.addListener(function () {
    controller.abort();
  });
  port.onMessage.addListener(function (msg) {
    if (msg && typeof msg.offerId === "string") {
      // FACEIT: the URL comes only from the player's own download, never from the page.
      readOffers().then(function (offers) {
        var offer = liveOffers(offers).find(function (o) {
          return o.offerId === msg.offerId;
        });
        if (!offer || !FACEIT.isFaceitDemoUrl(offer.url)) {
          port.postMessage({ type: "error", code: "FACEIT_OFFER_EXPIRED" });
          return;
        }
        D.streamFile(faceitPort(port, offer.offerId), offer.url, FACEIT, controller.signal);
      });
      return;
    }
    var adapter = msg && A.fileAdapter(msg.url);
    if (!adapter) {
      port.postMessage({ type: "error", code: "URL_NOT_ALLOWED" });
      return;
    }
    D.streamFile(port, msg.url, adapter, controller.signal);
  });
});

/* ───────────── 1.3.0 · direct import (popup → signed-in CS2 PRO tab) ───────────── */
var DIRECT = self.CS2PRO_DIRECT;
var IMPORTS_KEY = "directImports";
var APP_TABS_KEY = "appTabs";
var LISTS_KEY = "directLists";
var IMPORT_KEEP_MS = 2 * 60 * 60 * 1000;
var LOGIN_WAIT_MS = 15 * 60 * 1000;
var APP_URL = "https://gamepro.network/upload";
var ACK_TIMEOUT_MS = 8000;

async function readKey(key, fallback) {
  var v = (await chrome.storage.session.get(key))[key];
  return v === undefined ? fallback : v;
}
async function writeKey(key, value) {
  await chrome.storage.session.set({ [key]: value });
}
async function readImports() {
  var now = Date.now();
  var all = await readKey(IMPORTS_KEY, []);
  return all.filter(function (op) {
    return now - op.createdAt < IMPORT_KEEP_MS;
  });
}
/*
 * Every read-modify-write of the session state runs one after another: progress events arrive
 * many per second, and two interleaved writes would let an older state overwrite a newer one
 * (a finished import shown as "97 %").
 */
var stateQueue = Promise.resolve();
function serial(fn) {
  var run = stateQueue.then(fn, fn);
  stateQueue = run.then(
    function () {},
    function () {},
  );
  return run;
}
function updateImport(requestId, fn) {
  return serial(async function () {
    var all = await readImports();
    var i = all.findIndex(function (op) {
      return op.requestId === requestId;
    });
    if (i < 0) return null;
    all[i] = fn(all[i]);
    await writeKey(IMPORTS_KEY, all.slice(-10));
    return all[i];
  });
}

/** Signed-in CS2 PRO tabs (the page said "appReady"), most recent first. */
async function readyAppTabs() {
  var map = await readKey(APP_TABS_KEY, {});
  return Object.keys(map)
    .filter(function (id) {
      return map[id] && map[id].ready;
    })
    .sort(function (a, b) {
      return map[b].at - map[a].at;
    })
    .map(Number);
}
function setAppTab(tabId, patch) {
  return serial(async function () {
    var map = await readKey(APP_TABS_KEY, {});
    if (patch === null) delete map[tabId];
    else map[tabId] = Object.assign({}, map[tabId] || {}, patch);
    await writeKey(APP_TABS_KEY, map);
  });
}

function tabSend(tabId, message) {
  return new Promise(function (resolve) {
    try {
      chrome.tabs.sendMessage(tabId, message, function (r) {
        resolve(chrome.runtime.lastError ? null : r || { ok: true });
      });
    } catch (e) {
      resolve(null);
    }
  });
}

/** Sends the request to a signed-in CS2 PRO tab, or opens CS2 PRO (login) and waits for it. */
async function dispatchImport(requestId) {
  var ops = await readImports();
  var op = ops.find(function (o) {
    return o.requestId === requestId;
  });
  if (!op || DIRECT.isTerminal(op.stage) || op.tabId) return;
  var tabs = await readyAppTabs();
  for (var i = 0; i < tabs.length; i++) {
    var sent = await tabSend(tabs[i], {
      op: "directImport",
      request: {
        requestId: op.requestId,
        platform: op.platform,
        keys: op.keys,
        resumed: Boolean(op.resumed),
      },
    });
    if (sent) {
      var tab = tabs[i];
      await updateImport(requestId, function (o) {
        return Object.assign({}, o, {
          tabId: tab,
          stage: o.stage === "waiting_login" ? "connecting" : o.stage,
        });
      });
      // The signed-in app answers at once (directAck). No answer: that tab is not a signed-in CS2 PRO
      // page any more (signed out, reloading…): forget it and try again (another tab or the login).
      setTimeout(function () {
        readImports().then(async function (ops2) {
          var cur = ops2.find(function (o) {
            return o.requestId === requestId;
          });
          if (!cur || cur.acked || cur.tabId !== tab || DIRECT.opDone(cur)) return;
          await setAppTab(tab, { ready: false, at: Date.now() });
          await updateImport(requestId, function (o) {
            var n = Object.assign({}, o);
            delete n.tabId;
            return n;
          });
          dispatchImport(requestId);
        });
      }, ACK_TIMEOUT_MS);
      return;
    }
    await setAppTab(tabs[i], null);
  }
  // No signed-in CS2 PRO tab: open CS2 PRO (its own sign-in when needed) and wait for "appReady".
  await updateImport(requestId, function (o) {
    return Object.assign({}, o, {
      stage: "waiting_login",
      resumed: true,
      waitingSince: o.waitingSince || Date.now(),
    });
  });
  openApp();
}

function openApp() {
  chrome.tabs.create({ url: APP_URL }, function () {
    void chrome.runtime.lastError;
  });
}

async function dispatchWaiting() {
  var ops = await readImports();
  var now = Date.now();
  for (var i = 0; i < ops.length; i++) {
    var op = ops[i];
    if (op.stage !== "waiting_login" || op.tabId) continue;
    if (now - (op.waitingSince || now) > LOGIN_WAIT_MS) {
      await updateImport(op.requestId, function (o) {
        return DIRECT.applyEvent(o, { key: null, stage: "failed", code: "LOGIN_TIMEOUT" });
      });
      continue;
    }
    await dispatchImport(op.requestId);
  }
}

if (chrome.tabs && chrome.tabs.onRemoved)
  chrome.tabs.onRemoved.addListener(function (tabId) {
    setAppTab(tabId, null);
    readImports().then(function (ops) {
      ops
        .filter(function (o) {
          return o.tabId === tabId && !DIRECT.opDone(o);
        })
        .forEach(function (o) {
          updateImport(o.requestId, function (cur) {
            // Bytes not uploaded yet stop with the page; an upload already sent keeps processing.
            var next = JSON.parse(JSON.stringify(cur));
            next.keys.forEach(function (k) {
              var it = next.items[k] || { stage: "queued" };
              if (it.stage === "processing" || DIRECT.isTerminal(it.stage)) return;
              next.items[k] = { stage: "failed", percent: null, code: "APP_TAB_CLOSED" };
            });
            next.tabClosed = true;
            if (DIRECT.opDone(next)) next.stage = DIRECT.summary(next);
            return next;
          });
        });
    });
  });

/** The extension's own pages (the popup) — never a web page, even one with the content script. */
function setList(platform, value) {
  return serial(async function () {
    var lists = await readKey(LISTS_KEY, {});
    lists[platform] = value;
    await writeKey(LISTS_KEY, lists);
  });
}

function fromPopup(sender) {
  if (!sender || sender.id !== chrome.runtime.id || typeof sender.url !== "string") return false;
  return sender.url.indexOf("chrome-extension://" + chrome.runtime.id + "/") === 0;
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || typeof msg !== "object" || typeof msg.op !== "string") return false;

  // ── from the popup ──
  if (fromPopup(sender)) {
    if (msg.op === "directStart") {
      if (!DIRECT.validSelection(msg.platform, msg.keys)) {
        sendResponse({ ok: false, code: "INVALID_SELECTION" });
        return false;
      }
      serial(async function () {
        var ops = await readImports();
        // Same selection still running: the same request (never a second import).
        var same = ops.find(function (o) {
          return !DIRECT.opDone(o) && DIRECT.sameSelection(o, msg.platform, msg.keys);
        });
        if (same) {
          sendResponse({ ok: true, requestId: same.requestId, duplicate: true });
          return;
        }
        var labels = {};
        msg.keys.forEach(function (k) {
          var l = msg.labels && typeof msg.labels[k] === "string" ? msg.labels[k] : "";
          labels[k] = l.slice(0, 80);
        });
        var op = {
          requestId: crypto.randomUUID(),
          platform: msg.platform,
          keys: msg.keys.slice(),
          labels: labels,
          items: {},
          stage: "queued",
          createdAt: Date.now(),
        };
        ops.push(op);
        await writeKey(IMPORTS_KEY, ops.slice(-10));
        sendResponse({ ok: true, requestId: op.requestId, duplicate: false });
        dispatchImport(op.requestId);
      });
      return true;
    }
    if (msg.op === "directCancel" && typeof msg.requestId === "string") {
      readImports().then(async function (ops) {
        var op = ops.find(function (o) {
          return o.requestId === msg.requestId;
        });
        if (!op || DIRECT.opDone(op)) {
          sendResponse({ ok: false });
          return;
        }
        if (op.tabId) await tabSend(op.tabId, { op: "directCancel", requestId: op.requestId });
        else
          await updateImport(op.requestId, function (o) {
            return DIRECT.applyEvent(o, { key: null, stage: "cancelled" });
          });
        sendResponse({ ok: true });
      });
      return true;
    }
    if (msg.op === "directList" && DIRECT.PLATFORMS.indexOf(msg.platform) >= 0) {
      (async function () {
        var tabs = await readyAppTabs();
        var listId = crypto.randomUUID();
        if (!tabs.length) {
          await setList(msg.platform, { state: "needs_app", at: Date.now() });
          sendResponse({ ok: false, code: "NEEDS_APP" });
          return;
        }
        await setList(msg.platform, { listId: listId, state: "loading", at: Date.now() });
        var sent = await tabSend(tabs[0], {
          op: "directList",
          request: { listId: listId, platform: msg.platform },
        });
        sendResponse({ ok: Boolean(sent), listId: listId });
      })();
      return true;
    }
    if (msg.op === "openApp") {
      readyAppTabs().then(function (tabs) {
        if (tabs.length && chrome.tabs.update)
          chrome.tabs.update(tabs[0], { active: true }, function () {
            void chrome.runtime.lastError;
          });
        else openApp();
        sendResponse({ ok: true });
      });
      return true;
    }
    return false;
  }

  // ── from a CS2 PRO page (content.js relay) ──
  if (["appReady", "directAck", "directEvent", "directListResult"].indexOf(msg.op) < 0)
    return false;
  if (!senderAllowed(sender) || !sender.tab || typeof sender.tab.id !== "number") return false;
  var tabId = sender.tab.id;
  if (msg.op === "appReady") {
    setAppTab(tabId, { ready: true, at: Date.now() }).then(dispatchWaiting);
    sendResponse({ ok: true });
    return false;
  }
  if (msg.op === "directAck" && typeof msg.requestId === "string") {
    updateImport(msg.requestId, function (o) {
      return o.tabId === tabId ? Object.assign({}, o, { acked: true }) : o;
    });
    sendResponse({ ok: true });
    return false;
  }
  if (msg.op === "directEvent" && msg.event && typeof msg.event.requestId === "string") {
    updateImport(msg.event.requestId, function (o) {
      // Only the tab that received the request may report on it.
      return o.tabId === tabId ? DIRECT.applyEvent(o, msg.event) : o;
    });
    sendResponse({ ok: true });
    return false;
  }
  if (msg.op === "directListResult" && typeof msg.listId === "string") {
    serial(async function () {
      var lists = await readKey(LISTS_KEY, {});
      var platform = Object.keys(lists).find(function (p) {
        return lists[p] && lists[p].listId === msg.listId;
      });
      if (!platform) return;
      var items = Array.isArray(msg.items)
        ? msg.items
            .slice(0, 40)
            .filter(function (it) {
              return it && typeof it.key === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(it.key);
            })
            .map(function (it) {
              return {
                key: it.key,
                label: typeof it.label === "string" ? it.label.slice(0, 80) : "",
                at: typeof it.at === "string" || typeof it.at === "number" ? it.at : null,
                size: typeof it.size === "number" ? it.size : null,
              };
            })
        : [];
      lists[platform] = msg.ok
        ? { listId: msg.listId, state: "ok", items: items, at: Date.now() }
        : {
            listId: msg.listId,
            state: "error",
            code: typeof msg.code === "string" ? msg.code.slice(0, 64) : "LIST_ERROR",
            at: Date.now(),
          };
      await writeKey(LISTS_KEY, lists);
    });
    sendResponse({ ok: true });
    return false;
  }
  return false;
});
