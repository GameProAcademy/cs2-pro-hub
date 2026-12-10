/*
 * CS2 PRO — Match Importer · page classifier (v1.2.0). Pure: looks only at the URL string of the
 * active tab (given by Chrome to the popup through activeTab, or to the service worker for the hosts
 * the extension already has permission for). It never reads page content.
 *
 *   platform: "steam" | "gamersclub" | "faceit" | "cs2pro" | null
 *   page:     "matches"  — the area where demos can be imported (or, on FACEIT, downloaded)
 *             "other"    — the platform, but not that area
 *             "app"      — a CS2 PRO page
 *             "none"     — anything else (or no readable URL)
 *   matchesUrl: the platform's own official page to go to ("Acessar partidas").
 */
(function (root) {
  var CS2PRO_HOSTS = ["gamepro.network", "www.gamepro.network", "gameprohub.lovable.app"];
  var MATCHES_URL = {
    steam: "https://steamcommunity.com/my/gcpd/730?tab=matchhistorypremier",
    gamersclub: "https://gamersclub.com.br/my-matches",
    faceit: "https://www.faceit.com/",
  };
  var CS2PRO_URL = "https://gamepro.network";

  function hostIs(host, base) {
    return host === base || host.slice(-(base.length + 1)) === "." + base;
  }

  function classify(raw) {
    var u;
    try {
      u = new URL(String(raw || ""));
    } catch (e) {
      return { platform: null, page: "none", matchesUrl: null };
    }
    if (u.protocol !== "https:" || u.username || u.password)
      return { platform: null, page: "none", matchesUrl: null };
    var h = u.hostname.toLowerCase();
    var p = u.pathname;
    if (CS2PRO_HOSTS.indexOf(h) >= 0) return { platform: "cs2pro", page: "app", matchesUrl: null };
    if (hostIs(h, "steamcommunity.com") || hostIs(h, "store.steampowered.com")) {
      // Personal game data for CS2 (match history tabs): /my|/id/<x>|/profiles/<id> + /gcpd/730
      var steamOk =
        h === "steamcommunity.com" && /^\/(my|id\/[^/]+|profiles\/\d+)\/gcpd\/730\/?$/.test(p);
      return {
        platform: "steam",
        page: steamOk ? "matches" : "other",
        matchesUrl: MATCHES_URL.steam,
      };
    }
    if (hostIs(h, "gamersclub.com.br")) {
      var gcOk = /^\/(my-matches|minhas-partidas)(\/|$)|^\/lobby\/partida\/\d+/.test(p);
      return {
        platform: "gamersclub",
        page: gcOk ? "matches" : "other",
        matchesUrl: MATCHES_URL.gamersclub,
      };
    }
    if (hostIs(h, "faceit.com")) {
      // A match room is where FACEIT's own "Download demo" button lives.
      var fcOk = /^\/([a-z]{2}(-[a-z]{2})?\/)?cs2\/room\/[^/]+/i.test(p);
      return {
        platform: "faceit",
        page: fcOk ? "matches" : "other",
        matchesUrl: MATCHES_URL.faceit,
      };
    }
    return { platform: null, page: "none", matchesUrl: null };
  }

  /** CS2 PRO page that finishes the import (explicit click there; the extension never uploads). */
  function importUrl(platform, offerId) {
    var q = "?import=" + encodeURIComponent(platform);
    if (offerId) q += "&offer=" + encodeURIComponent(offerId);
    return CS2PRO_URL + "/upload" + q;
  }

  root.CS2PRO_PAGES = {
    classify: classify,
    importUrl: importUrl,
    MATCHES_URL: MATCHES_URL,
    CS2PRO_URL: CS2PRO_URL,
    INTEGRATIONS_URL: CS2PRO_URL + "/connected-accounts",
    UPLOAD_URL: CS2PRO_URL + "/upload",
  };
})(typeof self !== "undefined" ? self : globalThis);
