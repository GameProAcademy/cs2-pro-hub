/*
 * CS2 PRO — Match Importer · Gamers Club adapter.
 * Endpoints observed on gamersclub.com.br (docs/match-importer/GAMERSCLUB_INVESTIGATION.md):
 *   /api/v1/user/me · /api/box/init/<id> · /players/get_playerLobbyResults/<YYYY-MM>/<page>
 *   /lobby/match/<id>/1 · /lobby/demoDownload/<id>
 * Files: https://demos.gamersclub.com.br/<name>.dem (plain CS2 demo; not readable by pages — no CORS).
 */
(function (root) {
  var ID = "\\d{1,12}";
  var TEXT_PATHS = [
    new RegExp("^/api/v1/user/me$"),
    new RegExp("^/api/box/init/" + ID + "$"),
    /^\/players\/get_playerLobbyResults\/\d{4}-\d{2}\/(?:[1-9]|1\d|20)$/,
    new RegExp("^/lobby/match/" + ID + "/1$"),
    new RegExp("^/lobby/demoDownload/" + ID + "$"),
  ];
  var FILE_RE = /^https:\/\/demos\.gamersclub\.com\.br\/[A-Za-z0-9._-]{8,200}\.dem(\.(bz2|gz))?$/;

  function textRule(u) {
    if (u.protocol !== "https:" || u.hostname !== "gamersclub.com.br") return false;
    if (u.search || u.hash || u.username || u.password) return false;
    return TEXT_PATHS.some(function (re) {
      return re.test(u.pathname);
    });
  }

  /**
   * /api/v1/user/me also carries e-mail, name, country…: only id and steamid ever leave the extension.
   */
  function sanitize(url, text) {
    if (new URL(url).pathname !== "/api/v1/user/me") return text;
    try {
      var me = JSON.parse(text);
      return JSON.stringify({ id: me && me.id, steamid: me && me.steamid });
    } catch (e) {
      return "{}";
    }
  }

  root.CS2PRO_ADAPTERS = root.CS2PRO_ADAPTERS || {};
  root.CS2PRO_ADAPTERS.gamersclub = {
    id: "gamersclub",
    label: "Gamers Club",
    pageHosts: ["gamersclub.com.br"],
    isTextUrl: textRule,
    isFileUrl: function (raw) {
      return typeof raw === "string" && FILE_RE.test(raw);
    },
    isFinalTextHost: function (host) {
      return host === "gamersclub.com.br";
    },
    /** An expired demo path is redirected to the site's 404 page: follow, then require the demo host. */
    fileRedirect: "follow",
    isFinalFileHost: function (host) {
      return host === "demos.gamersclub.com.br";
    },
    refreshUrl: null,
    needsRefresh: function () {
      return false;
    },
    sanitize: sanitize,
  };
})(typeof self !== "undefined" ? self : globalThis);
