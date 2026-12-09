/*
 * CS2 PRO — Match Importer · FACEIT adapter (Missão 3, Frente 5).
 *
 * What it does NOT do (by design): no FACEIT Downloads API, no private/internal FACEIT endpoint,
 * no FACEIT page or API is ever fetched, no cookie is read or sent, no password, no token is
 * stored, no automated login, nothing that touches a CAPTCHA.
 *
 * How it works: the player downloads the demo HIMSELF on faceit.com (FACEIT's own "Download
 * demo" button). Chrome reports that download to the extension (`downloads` permission); when it
 * comes from FACEIT's demo CDN, the extension keeps a short-lived OFFER in session storage
 * (memory only, cleared when the browser closes, dropped after 15 minutes). When the player asks
 * CS2 PRO to import it, the extension fetches that same file URL once more, WITHOUT credentials,
 * and streams it to the CS2 PRO page, which uses the normal upload pipeline. The page never sees
 * the URL; it only refers to the offer id.
 */
(function (root) {
  var CDN_HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.faceit-cdn\.net$/;
  var DEMO_PATH = /\.dem(\.(gz|zst|bz2))?$/i;

  function isFaceitDemoUrl(raw) {
    try {
      var u = new URL(raw);
      return (
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        CDN_HOST.test(u.hostname) &&
        DEMO_PATH.test(u.pathname)
      );
    } catch (e) {
      return false;
    }
  }

  root.CS2PRO_ADAPTERS = root.CS2PRO_ADAPTERS || {};
  root.CS2PRO_ADAPTERS.faceit = {
    id: "faceit",
    label: "FACEIT",
    pageHosts: ["faceit.com"],
    /** No FACEIT page or API is ever read. */
    isTextUrl: function () {
      return false;
    },
    /** Never from a page: only offers captured from the player's own downloads are streamed. */
    isFileUrl: function () {
      return false;
    },
    isFinalTextHost: function () {
      return false;
    },
    fileRedirect: "error",
    isFinalFileHost: function (host) {
      return CDN_HOST.test(host);
    },
    refreshUrl: null,
    needsRefresh: function () {
      return false;
    },
    sanitize: function (_url, text) {
      return text;
    },
    isFaceitDemoUrl: isFaceitDemoUrl,
    OFFER_TTL_MS: 15 * 60 * 1000,
  };
})(typeof self !== "undefined" ? self : globalThis);
