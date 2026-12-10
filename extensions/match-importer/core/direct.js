/*
 * CS2 PRO — Match Importer · direct import (1.3.0). Pure helpers shared by the service worker and
 * the popup: request validation, item stages and the summary of an import.
 *
 * The extension never uploads and never sees a CS2 PRO credential: it only asks an open,
 * signed-in CS2 PRO tab to import the keys the player selected (Valve match id, Gamers Club match
 * id or FACEIT offer id). The CS2 PRO page re-checks everything with the player's session and uses
 * its normal upload pipeline.
 */
(function (root) {
  var PLATFORMS = ["steam", "gamersclub", "faceit"];
  var MAX_ITEMS = 3;
  var KEY = /^[A-Za-z0-9_-]{1,64}$/;
  var STAGES = [
    "queued",
    "waiting_login",
    "connecting",
    "checking",
    "acquiring",
    "preparing",
    "uploading",
    "sending",
    "processing",
    "needs_action",
    "completed",
    "duplicate",
    "failed",
    "cancelled",
  ];
  var TERMINAL = ["needs_action", "completed", "duplicate", "failed", "cancelled"];
  /** Paths the CS2 PRO page may hand back (match room or the identification step). */
  var PATH = /^\/(matches\/[0-9a-f-]{36}|upload\?identify=[0-9a-f-]{36})$/i;

  function validSelection(platform, keys) {
    if (PLATFORMS.indexOf(platform) < 0) return false;
    if (!Array.isArray(keys) || keys.length < 1 || keys.length > MAX_ITEMS) return false;
    for (var i = 0; i < keys.length; i++)
      if (typeof keys[i] !== "string" || !KEY.test(keys[i])) return false;
    return new Set(keys).size === keys.length;
  }

  function sameSelection(op, platform, keys) {
    if (op.platform !== platform || op.keys.length !== keys.length) return false;
    var a = op.keys.slice().sort().join(",");
    return a === keys.slice().sort().join(",");
  }

  function isTerminal(stage) {
    return TERMINAL.indexOf(stage) >= 0;
  }

  /** An import is finished when every item is in a terminal stage (or the whole request is). */
  function opDone(op) {
    if (isTerminal(op.stage)) return true;
    return op.keys.every(function (k) {
      return op.items[k] && isTerminal(op.items[k].stage);
    });
  }

  /**
   * Applies an event from the CS2 PRO page. Stages only move forward for an item (a late
   * "uploading" never overwrites "processing"); terminal stages are final.
   */
  function applyEvent(op, e) {
    if (!e || typeof e !== "object" || STAGES.indexOf(e.stage) < 0) return op;
    var next = JSON.parse(JSON.stringify(op));
    var pct =
      typeof e.percent === "number" && e.percent >= 0 && e.percent <= 100
        ? Math.round(e.percent)
        : null;
    var code = typeof e.code === "string" && /^[A-Z0-9_]{2,64}$/.test(e.code) ? e.code : null;
    var path = typeof e.path === "string" && PATH.test(e.path) ? e.path : null;
    if (e.key === null || e.key === undefined) {
      if (isTerminal(next.stage)) return next;
      next.stage = e.stage;
      if (code) next.code = code;
      if (isTerminal(e.stage))
        next.keys.forEach(function (k) {
          var it = next.items[k];
          if (!it || !isTerminal(it.stage))
            next.items[k] = { stage: e.stage, percent: null, code: code };
        });
      return next;
    }
    if (next.keys.indexOf(e.key) < 0) return next;
    var cur = next.items[e.key] || { stage: "queued", percent: null };
    if (isTerminal(cur.stage)) return next;
    if (STAGES.indexOf(e.stage) < STAGES.indexOf(cur.stage)) return next;
    next.items[e.key] = {
      stage: e.stage,
      percent: pct,
      code: code || null,
      path: path || cur.path || null,
    };
    if (!isTerminal(next.stage) && STAGES.indexOf(next.stage) < STAGES.indexOf("connecting"))
      next.stage = "connecting";
    if (opDone(next)) next.stage = summary(next);
    return next;
  }

  /** The request's overall stage once its items are done. */
  function summary(op) {
    var st = op.keys.map(function (k) {
      return (op.items[k] || {}).stage;
    });
    if (
      st.every(function (s) {
        return s === "cancelled";
      })
    )
      return "cancelled";
    if (
      st.some(function (s) {
        return s === "needs_action";
      })
    )
      return "needs_action";
    if (
      st.every(function (s) {
        return s === "failed" || s === "cancelled";
      })
    )
      return "failed";
    if (
      st.every(function (s) {
        return s === "duplicate";
      })
    )
      return "duplicate";
    return "completed";
  }

  root.CS2PRO_DIRECT = {
    PLATFORMS: PLATFORMS,
    MAX_ITEMS: MAX_ITEMS,
    STAGES: STAGES,
    validSelection: validSelection,
    sameSelection: sameSelection,
    isTerminal: isTerminal,
    opDone: opDone,
    applyEvent: applyEvent,
    summary: summary,
  };
})(typeof self !== "undefined" ? self : globalThis);
