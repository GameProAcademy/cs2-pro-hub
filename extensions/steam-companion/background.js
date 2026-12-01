/*
 * CS2 PRO Steam Companion — service worker.
 *
 * What it does: on request from a CS2 PRO page (relayed by content.js), it fetches
 *   1. the player's own Steam "Personal Game Data" match pages (premier / competitive / wingman),
 *   2. the player's own profile XML (to tell CS2 PRO which SteamID is logged in here),
 *   3. a Valve replay file (replayN.valve.net/730/<id>_<n>.dem.bz2) listed on those pages,
 * with this browser's own Steam cookies, and hands the bytes back to that page.
 *
 * What it never does: read, copy or send cookies, passwords, Steam Guard or tokens; fetch any URL
 * outside allowlist.js; talk to any server other than Steam/Valve; store anything.
 */
importScripts("allowlist.js");
var A = self.CS2PRO_ALLOWLIST;

var ALLOWED_ORIGINS = [
  "https://gamepro.network",
  "https://www.gamepro.network",
  "https://gameprohub.lovable.app",
];
var MAX_REPLAY_BYTES = 800 * 1024 * 1024;
var CHUNK = 1024 * 1024;

function senderAllowed(sender) {
  if (!sender || sender.id !== chrome.runtime.id || !sender.url) return false;
  var origin;
  try {
    origin = new URL(sender.url).origin;
  } catch (e) {
    return false;
  }
  if (ALLOWED_ORIGINS.indexOf(origin) >= 0) return true;
  return /^http:\/\/localhost(:\d+)?$/.test(origin);
}

async function fetchSteamText(url) {
  var res = await fetch(url, { credentials: "include", redirect: "follow", cache: "no-store" });
  // Steam web sessions expire after about a day; Steam's own refresh endpoint renews them from the
  // long-lived login cookie (same mechanism Steam's site uses). One attempt only.
  if (/^https:\/\/steamcommunity\.com\/login/.test(res.url)) {
    var refresh = new URL("https://login.steampowered.com/jwt/refresh");
    refresh.searchParams.set("redir", url);
    res = await fetch(refresh.toString(), {
      credentials: "include",
      redirect: "follow",
      cache: "no-store",
    });
  }
  if (!A.isAllowedFinalUrl(res.url)) return { ok: false, code: "UNEXPECTED_REDIRECT" };
  var text = await res.text();
  if (text.length > 8 * 1024 * 1024) return { ok: false, code: "RESPONSE_TOO_LARGE" };
  return { ok: true, status: res.status, finalUrl: res.url, text: text };
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!senderAllowed(sender) || !msg || typeof msg !== "object") return false;
  if (msg.op === "hello") {
    sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
    return false;
  }
  if (msg.op === "fetchText") {
    if (!A.isAllowedTextUrl(msg.url)) {
      sendResponse({ ok: false, code: "URL_NOT_ALLOWED" });
      return false;
    }
    fetchSteamText(msg.url).then(sendResponse, function () {
      sendResponse({ ok: false, code: "NETWORK_ERROR" });
    });
    return true;
  }
  sendResponse({ ok: false, code: "UNKNOWN_OP" });
  return false;
});

function toBase64(bytes) {
  var s = "";
  for (var i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

chrome.runtime.onConnect.addListener(function (port) {
  if (port.name !== "replay" || !senderAllowed(port.sender)) {
    port.disconnect();
    return;
  }
  var controller = new AbortController();
  port.onDisconnect.addListener(function () {
    controller.abort();
  });
  port.onMessage.addListener(async function (msg) {
    if (!msg || !A.isAllowedReplayUrl(msg.url)) {
      port.postMessage({ type: "error", code: "URL_NOT_ALLOWED" });
      return;
    }
    try {
      var res = await fetch(msg.url, {
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      });
      if (res.status === 404 || res.status === 410) {
        port.postMessage({ type: "error", code: "REPLAY_EXPIRED" });
        return;
      }
      if (!res.ok || !res.body) {
        port.postMessage({ type: "error", code: "REPLAY_HTTP_" + res.status });
        return;
      }
      var total = Number(res.headers.get("content-length") || 0);
      if (total > MAX_REPLAY_BYTES) {
        port.postMessage({ type: "error", code: "REPLAY_TOO_LARGE" });
        return;
      }
      port.postMessage({ type: "meta", total: total });
      var reader = res.body.getReader();
      var received = 0;
      var pending = [];
      var pendingBytes = 0;
      for (;;) {
        var step = await reader.read();
        if (step.done) break;
        received += step.value.length;
        if (received > MAX_REPLAY_BYTES) {
          controller.abort();
          port.postMessage({ type: "error", code: "REPLAY_TOO_LARGE" });
          return;
        }
        pending.push(step.value);
        pendingBytes += step.value.length;
        if (pendingBytes >= CHUNK) {
          var merged = new Uint8Array(pendingBytes);
          var off = 0;
          pending.forEach(function (p) {
            merged.set(p, off);
            off += p.length;
          });
          port.postMessage({ type: "chunk", b64: toBase64(merged) });
          pending = [];
          pendingBytes = 0;
        }
      }
      if (pendingBytes) {
        var last = new Uint8Array(pendingBytes);
        var o = 0;
        pending.forEach(function (p) {
          last.set(p, o);
          o += p.length;
        });
        port.postMessage({ type: "chunk", b64: toBase64(last) });
      }
      port.postMessage({ type: "end", received: received });
    } catch (e) {
      port.postMessage({
        type: "error",
        code: controller.signal.aborted ? "ABORTED" : "NETWORK_ERROR",
      });
    }
  });
});
