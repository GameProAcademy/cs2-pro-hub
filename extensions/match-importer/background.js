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
 */
importScripts(
  "adapters/steam.js",
  "adapters/gamersclub.js",
  "adapters/faceit.js",
  "core/allowlist.js",
  "core/download.js",
);
var A = self.CS2PRO_ALLOWLIST;
var D = self.CS2PRO_DOWNLOAD;
var FACEIT = self.CS2PRO_ADAPTERS.faceit;

/*
 * Missão 3 (F5) — FACEIT offers. A download the PLAYER started, whose final URL is FACEIT's demo
 * CDN, becomes an offer kept in chrome.storage.session (memory only, never on disk, cleared when
 * the browser closes) for 15 minutes. Pages only ever see {offerId, fileName, size, at}.
 */
var OFFERS_KEY = "faceitOffers";
async function readOffers() {
  var all = (await chrome.storage.session.get(OFFERS_KEY))[OFFERS_KEY] || [];
  var now = Date.now();
  var live = all.filter(function (o) {
    return now - o.at < FACEIT.OFFER_TTL_MS;
  });
  if (live.length !== all.length) await chrome.storage.session.set({ [OFFERS_KEY]: live });
  return live;
}
async function addOffer(item) {
  var url = item.finalUrl || item.url;
  if (!FACEIT.isFaceitDemoUrl(url)) return;
  var offers = await readOffers();
  if (
    offers.some(function (o) {
      return o.downloadId === item.id;
    })
  )
    return;
  var name =
    String(item.filename || "")
      .split(/[\\/]/)
      .pop() || "faceit-demo";
  offers.push({
    offerId: crypto.randomUUID(),
    downloadId: item.id,
    url: url,
    fileName: name.slice(0, 120),
    size: Number(item.totalBytes || item.fileSize || 0),
    at: Date.now(),
  });
  await chrome.storage.session.set({ [OFFERS_KEY]: offers.slice(-10) });
  chrome.action.setBadgeText({ text: String(Math.min(offers.length, 9)) }).catch(function () {});
}
if (chrome.downloads && chrome.downloads.onChanged) {
  chrome.downloads.onChanged.addListener(function (delta) {
    if (!delta || !delta.state || delta.state.current !== "complete") return;
    chrome.downloads.search({ id: delta.id }, function (items) {
      if (items && items[0]) addOffer(items[0]);
    });
  });
}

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
          offers: offers.map(function (o) {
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
        var offer = offers.find(function (o) {
          return o.offerId === msg.offerId;
        });
        if (!offer || !FACEIT.isFaceitDemoUrl(offer.url)) {
          port.postMessage({ type: "error", code: "FACEIT_OFFER_EXPIRED" });
          return;
        }
        D.streamFile(port, offer.url, FACEIT, controller.signal);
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
