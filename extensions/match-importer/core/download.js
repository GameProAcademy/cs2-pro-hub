/*
 * CS2 PRO — Match Importer · shared download module: streams an allow-listed demo file to the CS2 PRO
 * page in 1 MB base64 chunks over a runtime Port (runtime messages cannot carry binary).
 */
(function (root) {
  var MAX_FILE_BYTES = 1536 * 1024 * 1024; // pipeline cap (MAX_DEMO_SIZE_BYTES = 1.5 GB)
  var CHUNK = 1024 * 1024;

  function toBase64(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i += 0x8000)
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  async function streamFile(port, url, adapter, signal) {
    var res;
    try {
      res = await fetch(url, {
        credentials: "omit",
        redirect: adapter.fileRedirect,
        cache: "no-store",
        signal: signal,
      });
    } catch (e) {
      port.postMessage({ type: "error", code: signal.aborted ? "ABORTED" : "NETWORK_ERROR" });
      return;
    }
    var finalHost = "";
    try {
      finalHost = new URL(res.url).hostname;
    } catch (e) {
      finalHost = "";
    }
    if (!adapter.isFinalFileHost(finalHost)) {
      port.postMessage({
        type: "error",
        code: adapter.id === "gamersclub" ? "GC_DEMO_EXPIRED" : "UNEXPECTED_REDIRECT",
      });
      return;
    }
    if (res.status === 404 || res.status === 410) {
      port.postMessage({
        type: "error",
        code: adapter.id === "gamersclub" ? "GC_DEMO_EXPIRED" : "REPLAY_EXPIRED",
      });
      return;
    }
    if (!res.ok || !res.body) {
      port.postMessage({ type: "error", code: "FILE_HTTP_" + res.status });
      return;
    }
    var total = Number(res.headers.get("content-length") || 0);
    if (total > MAX_FILE_BYTES) {
      port.postMessage({ type: "error", code: "FILE_TOO_LARGE" });
      return;
    }
    port.postMessage({ type: "meta", total: total });
    var reader = res.body.getReader();
    var received = 0;
    var pending = [];
    var pendingBytes = 0;
    function flush() {
      if (!pendingBytes) return;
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
    try {
      for (;;) {
        var step = await reader.read();
        if (step.done) break;
        received += step.value.length;
        if (received > MAX_FILE_BYTES) {
          port.postMessage({ type: "error", code: "FILE_TOO_LARGE" });
          return;
        }
        pending.push(step.value);
        pendingBytes += step.value.length;
        if (pendingBytes >= CHUNK) flush();
      }
    } catch (e) {
      // A connection cut mid-file must never look like a complete file.
      port.postMessage({
        type: "error",
        code: signal.aborted ? "ABORTED" : "DOWNLOAD_INTERRUPTED",
      });
      return;
    }
    if (total && received !== total) {
      port.postMessage({ type: "error", code: "DOWNLOAD_INCOMPLETE" });
      return;
    }
    flush();
    port.postMessage({ type: "end", received: received });
  }

  root.CS2PRO_DOWNLOAD = { streamFile: streamFile, MAX_FILE_BYTES: MAX_FILE_BYTES };
})(typeof self !== "undefined" ? self : globalThis);
