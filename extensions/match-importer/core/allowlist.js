/*
 * CS2 PRO — Match Importer · core allowlist. The ONLY URLs this extension ever fetches are the ones an
 * adapter accepts. Loaded after adapters/*.js (background.js) and by the CS2 PRO test-suite.
 */
(function (root) {
  function adapters() {
    var a = root.CS2PRO_ADAPTERS || {};
    return Object.keys(a).map(function (k) {
      return a[k];
    });
  }
  function parse(raw) {
    try {
      var u = new URL(raw);
      if (u.username || u.password) return null;
      return u;
    } catch (e) {
      return null;
    }
  }
  function textAdapter(raw) {
    var u = parse(raw);
    if (!u) return null;
    return (
      adapters().find(function (a) {
        return a.isTextUrl(u);
      }) || null
    );
  }
  function fileAdapter(raw) {
    return (
      adapters().find(function (a) {
        return a.isFileUrl(raw);
      }) || null
    );
  }
  root.CS2PRO_ALLOWLIST = {
    textAdapter: textAdapter,
    fileAdapter: fileAdapter,
    isAllowedTextUrl: function (raw) {
      return textAdapter(raw) !== null;
    },
    isAllowedFileUrl: function (raw) {
      return fileAdapter(raw) !== null;
    },
    /** Backwards-compatible names (Steam Companion 0.1). */
    isAllowedReplayUrl: function (raw) {
      return fileAdapter(raw) !== null;
    },
    isAllowedFinalUrl: function (raw) {
      var u = parse(raw);
      return (
        !!u &&
        u.protocol === "https:" &&
        adapters().some(function (a) {
          return a.isFinalTextHost(u.hostname);
        })
      );
    },
    platformOfPage: function (raw) {
      var u = parse(raw);
      if (!u) return null;
      var hit = adapters().find(function (a) {
        return a.pageHosts.some(function (h) {
          return u.hostname === h || u.hostname.endsWith("." + h);
        });
      });
      return hit ? hit.id : null;
    },
  };
})(typeof self !== "undefined" ? self : globalThis);
