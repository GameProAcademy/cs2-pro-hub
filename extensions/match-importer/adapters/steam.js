/*
 * CS2 PRO — Match Importer · Steam adapter.
 * Text pages: the player's own "Personal Game Data" match tabs and profile XML on steamcommunity.com.
 * Files: Valve replay files (replayN.valve.net/730/<matchid>_<n>.dem.bz2).
 */
(function (root) {
  var TABS = ["matchhistorypremier", "matchhistorycompetitive", "matchhistorywingman"];
  var TOKEN_RE = /^[A-Za-z0-9_\-]{1,200}$/;
  var REPLAY_RE = /^https?:\/\/replay\d{1,4}\.valve\.net\/730\/\d{1,24}_\d{1,12}\.dem\.bz2$/;

  function textRule(u) {
    if (u.protocol !== "https:" || u.hostname !== "steamcommunity.com") return false;
    if (u.pathname === "/my/" || u.pathname === "/my") return u.search === "?xml=1";
    if (u.pathname !== "/my/gcpd/730" && u.pathname !== "/my/gcpd/730/") return false;
    var keys = [];
    var ok = true;
    u.searchParams.forEach(function (value, key) {
      keys.push(key);
      if (key === "ajax") ok = ok && value === "1";
      else if (key === "tab") ok = ok && TABS.indexOf(value) >= 0;
      else if (key === "continue_token") ok = ok && TOKEN_RE.test(value);
      else ok = false;
    });
    return (
      ok &&
      keys.indexOf("tab") >= 0 &&
      keys.indexOf("ajax") >= 0 &&
      new Set(keys).size === keys.length
    );
  }

  root.CS2PRO_ADAPTERS = root.CS2PRO_ADAPTERS || {};
  root.CS2PRO_ADAPTERS.steam = {
    id: "steam",
    label: "Steam",
    /** Pages where the popup recognises the platform. */
    pageHosts: ["steamcommunity.com", "store.steampowered.com"],
    isTextUrl: textRule,
    isFileUrl: function (raw) {
      return typeof raw === "string" && REPLAY_RE.test(raw);
    },
    /** Steam may bounce through its own login / session-refresh hosts. */
    isFinalTextHost: function (host) {
      return host === "steamcommunity.com" || host === "login.steampowered.com";
    },
    /** Valve replay hosts never redirect; any redirect is refused. */
    fileRedirect: "error",
    isFinalFileHost: function (host) {
      return /^replay\d{1,4}\.valve\.net$/.test(host);
    },
    /** Steam web sessions expire after ~1 day; Steam's own refresh endpoint renews them. */
    refreshUrl: function (target) {
      var r = new URL("https://login.steampowered.com/jwt/refresh");
      r.searchParams.set("redir", target);
      return r.toString();
    },
    needsRefresh: function (finalUrl) {
      return /^https:\/\/steamcommunity\.com\/login/.test(finalUrl);
    },
    /** Response text passes through unchanged. */
    sanitize: null,
    TABS: TABS,
  };
})(typeof self !== "undefined" ? self : globalThis);
