/*
 * CS2 PRO Steam Companion — content script on CS2 PRO pages only.
 * Relays allow-listed requests from the page (same window, same origin) to the service worker and
 * returns the answers. It reads nothing from the page and injects nothing into it.
 */
(function () {
  var NS = "cs2pro-steam-companion";
  var VERSION = chrome.runtime.getManifest().version;

  function reply(payload, transfer) {
    window.postMessage(
      Object.assign({ ns: NS, dir: "res" }, payload),
      window.location.origin,
      transfer || [],
    );
  }

  function fromBase64(b64) {
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  window.addEventListener("message", function (event) {
    if (event.source !== window || event.origin !== window.location.origin) return;
    var msg = event.data;
    if (!msg || msg.ns !== NS || msg.dir !== "req" || typeof msg.id !== "string") return;

    if (msg.op === "hello") {
      chrome.runtime.sendMessage({ op: "hello" }, function (r) {
        reply({ id: msg.id, ok: Boolean(r && r.ok), version: VERSION });
      });
      return;
    }

    if (msg.op === "fetchText") {
      chrome.runtime.sendMessage({ op: "fetchText", url: msg.url }, function (r) {
        if (chrome.runtime.lastError || !r) {
          reply({ id: msg.id, ok: false, code: "EXTENSION_ERROR" });
          return;
        }
        reply({
          id: msg.id,
          ok: r.ok,
          code: r.code,
          status: r.status,
          finalUrl: r.finalUrl,
          text: r.text,
        });
      });
      return;
    }

    if (msg.op === "fetchReplay") {
      var port = chrome.runtime.connect({ name: "replay" });
      var parts = [];
      var received = 0;
      var total = 0;
      port.onMessage.addListener(function (m) {
        if (m.type === "meta") {
          total = m.total || 0;
          return;
        }
        if (m.type === "chunk") {
          var bytes = fromBase64(m.b64);
          parts.push(bytes);
          received += bytes.length;
          window.postMessage(
            { ns: NS, dir: "progress", id: msg.id, received: received, total: total },
            window.location.origin,
          );
          return;
        }
        if (m.type === "end") {
          var all = new Uint8Array(received);
          var off = 0;
          parts.forEach(function (p) {
            all.set(p, off);
            off += p.length;
          });
          parts = [];
          reply({ id: msg.id, ok: true, data: all.buffer }, [all.buffer]);
          port.disconnect();
          return;
        }
        if (m.type === "error") {
          reply({ id: msg.id, ok: false, code: m.code });
          port.disconnect();
        }
      });
      port.postMessage({ url: msg.url });
      return;
    }
  });

  window.postMessage({ ns: NS, dir: "ready", version: VERSION }, window.location.origin);
})();
