/*
 * CS2 PRO Steam Companion — the ONLY URLs this extension will ever fetch.
 * Shared by background.js (enforcement) and the CS2 PRO test-suite (src/.../companionAllowlist).
 */
(function (root) {
  var TABS = ["matchhistorypremier", "matchhistorycompetitive", "matchhistorywingman"];
  var REPLAY_RE = /^https?:\/\/replay\d{1,4}\.valve\.net\/730\/\d{1,24}_\d{1,12}\.dem\.bz2$/;
  var TOKEN_RE = /^[A-Za-z0-9_\-]{1,200}$/;

  function isAllowedTextUrl(raw) {
    var u;
    try {
      u = new URL(raw);
    } catch (e) {
      return false;
    }
    if (
      u.protocol !== "https:" ||
      u.hostname !== "steamcommunity.com" ||
      u.username ||
      u.password ||
      u.hash
    )
      return false;
    if (u.pathname === "/my/" || u.pathname === "/my") {
      return u.search === "?xml=1";
    }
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

  function isAllowedReplayUrl(raw) {
    return typeof raw === "string" && REPLAY_RE.test(raw);
  }

  /** Steam may bounce through its login/refresh hosts; anything else after redirects is refused. */
  function isAllowedFinalUrl(raw) {
    var u;
    try {
      u = new URL(raw);
    } catch (e) {
      return false;
    }
    return (
      u.protocol === "https:" &&
      (u.hostname === "steamcommunity.com" || u.hostname === "login.steampowered.com")
    );
  }

  var api = {
    isAllowedTextUrl: isAllowedTextUrl,
    isAllowedReplayUrl: isAllowedReplayUrl,
    isAllowedFinalUrl: isAllowedFinalUrl,
    TABS: TABS,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CS2PRO_ALLOWLIST = api;
})(typeof self !== "undefined" ? self : globalThis);
