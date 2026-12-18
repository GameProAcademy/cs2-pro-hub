/*
 * CS2 PRO — Match Importer · popup (1.3.0). Shows what the extension can do on the ACTIVE tab, from
 * its URL only (activeTab), plus the FACEIT downloads the player made.
 * 1.3.0 — direct import: the player selects demos here and clicks once; the popup only talks to the
 * extension's own service worker (chrome.runtime.sendMessage), which hands the selection to the
 * signed-in CS2 PRO tab. The popup itself never fetches, never uploads and never sees a credential;
 * progress comes from chrome.storage.session, so closing the popup never stops or loses an import.
 *
 * States: A recognized platform · B wrong page · C import area · D demo ready · E unavailable ·
 * F CS2 PRO (extension active).
 */
(function () {
  var P = self.CS2PRO_PAGES;
  var I18N = self.CS2PRO_I18N;
  var OFFER_TTL_MS = 15 * 60 * 1000;
  var KEEP_MS = 60 * 60 * 1000;
  var LABEL = {
    steam: "Steam",
    gamersclub: "Gamers Club",
    faceit: "FACEIT",
    cs2pro: "CS2 INSIGHTS",
  };
  var DIRECT = self.CS2PRO_DIRECT;
  var t = I18N.translator("en");
  var currentPlatform = null;
  var selected = {};
  var lastLists = {};
  var locale = "en";

  var $ = function (id) {
    return document.getElementById(id);
  };

  function open(url) {
    chrome.tabs.create({ url: url }, function () {
      void chrome.runtime.lastError;
      window.close();
    });
  }

  function button(label, url, primary, attr) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = primary ? "btn primary" : "btn";
    b.textContent = label;
    if (attr) b.setAttribute(attr[0], attr[1]);
    b.addEventListener("click", function () {
      open(url);
    });
    return b;
  }

  function action(label, primary, attr, onClick) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = primary ? "btn primary" : "btn";
    b.textContent = label;
    if (attr) b.setAttribute(attr[0], attr[1]);
    b.addEventListener("click", onClick);
    return b;
  }

  function send(msg) {
    return new Promise(function (resolve) {
      chrome.runtime.sendMessage(msg, function (r) {
        resolve(chrome.runtime.lastError ? null : r);
      });
    });
  }

  function requestList(platform) {
    selected = {};
    send({ op: "directList", platform: platform });
  }

  function startImport(platform, keys, labels) {
    send({ op: "directStart", platform: platform, keys: keys, labels: labels }).then(function () {
      selected = {};
    });
  }

  function errText(code) {
    if (!code) return t("err.generic");
    if (/MISMATCH/.test(code)) return t("err.ACCOUNT_MISMATCH");
    if (code === "GC_STEAM_NOT_LINKED") return t("err.NO_VERIFIED_STEAM");
    var k = "err." + code;
    var v = t(k);
    return v === k ? t("err.generic") : v;
  }

  function when(at) {
    if (at === null || at === undefined || at === "") return "";
    var d = new Date(at);
    if (isNaN(d.getTime())) return "";
    try {
      return d.toLocaleString(locale, {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch (e) {
      return "";
    }
  }

  /** Steam / Gamers Club: the matches CS2 PRO says the player can import now (checkboxes, max 3). */
  function renderList(lists) {
    lastLists = lists || {};
    var box = $("direct");
    var platform = currentPlatform;
    var l = platform ? lastLists[platform] : null;
    box.hidden = !platform || !l;
    if (box.hidden) return;
    box.setAttribute("data-list-state", l.state);
    var ul = $("direct-list");
    var acts = $("direct-actions");
    ul.textContent = "";
    acts.textContent = "";
    var hint = $("direct-hint");
    if (l.state === "loading") {
      hint.textContent = t("list.loading");
      return;
    }
    if (l.state === "needs_app") {
      hint.textContent = t("list.needsApp");
      acts.appendChild(
        action(t("openApp"), true, ["data-open-app", "1"], function () {
          send({ op: "openApp" }).then(function () {
            window.close();
          });
        }),
      );
      return;
    }
    if (l.state === "error") {
      hint.textContent = t("list.error") + " " + errText(l.code);
      acts.appendChild(
        action(t("findMatches"), false, ["data-direct-list", platform], function () {
          requestList(platform);
        }),
      );
      return;
    }
    var items = l.items || [];
    if (!items.length) {
      hint.textContent = t("list.empty");
      return;
    }
    hint.textContent = t("list.pick", { n: DIRECT.MAX_ITEMS });
    var count = Object.keys(selected).length;
    items.forEach(function (it) {
      var li = document.createElement("li");
      var id = "pick-" + it.key;
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.id = id;
      cb.checked = Boolean(selected[it.key]);
      cb.disabled = !cb.checked && count >= DIRECT.MAX_ITEMS;
      cb.setAttribute("data-pick", it.key);
      cb.addEventListener("change", function () {
        if (cb.checked) selected[it.key] = it.label || it.key;
        else delete selected[it.key];
        renderList(lastLists);
      });
      var label = document.createElement("label");
      label.htmlFor = id;
      label.textContent = [it.label, when(it.at)].filter(Boolean).join(" · ") || it.key;
      li.appendChild(cb);
      li.appendChild(label);
      ul.appendChild(li);
    });
    var keys = Object.keys(selected);
    var go = action(
      t("importN", { n: keys.length }),
      true,
      ["data-direct-import", platform],
      function () {
        startImport(platform, keys, selected);
      },
    );
    go.disabled = keys.length === 0;
    acts.appendChild(go);
  }

  /** Imports started from this browser: real stages reported by the CS2 PRO page. */
  function renderImports(ops) {
    var box = $("imports");
    var ul = $("imports-list");
    ul.textContent = "";
    var rows = (ops || []).slice().reverse();
    box.hidden = !rows.length;
    $("imports-title").textContent = t("imports.title");
    var importing = false;
    rows.forEach(function (op) {
      var done = DIRECT.opDone(op);
      if (!done) importing = true;
      var li = document.createElement("li");
      li.className = "import";
      li.setAttribute("data-import", op.requestId);
      li.setAttribute("data-import-stage", op.stage);
      var head = document.createElement("p");
      head.className = "meta";
      head.textContent = LABEL[op.platform] + " · " + t("stage." + op.stage);
      li.appendChild(head);
      op.keys.forEach(function (k) {
        var it = op.items[k] || {
          stage: op.stage === "waiting_login" ? "waiting_login" : "queued",
        };
        var row = document.createElement("div");
        row.className = "item";
        row.setAttribute("data-item-stage", it.stage);
        var name = document.createElement("span");
        name.className = "name";
        name.textContent = (op.labels && op.labels[k]) || k;
        var st = document.createElement("span");
        st.className = "stage";
        st.textContent =
          t("stage." + it.stage) +
          (typeof it.percent === "number" && !DIRECT.isTerminal(it.stage)
            ? " " + it.percent + "%"
            : "");
        row.appendChild(name);
        row.appendChild(st);
        if (typeof it.percent === "number" && !DIRECT.isTerminal(it.stage)) {
          var bar = document.createElement("progress");
          bar.max = 100;
          bar.value = it.percent;
          row.appendChild(bar);
        }
        if (it.stage === "failed" || it.stage === "cancelled") {
          var err = document.createElement("p");
          err.className = "err";
          err.textContent = errText(it.code);
          row.appendChild(err);
        }
        if (
          it.path &&
          (it.stage === "completed" || it.stage === "duplicate" || it.stage === "needs_action")
        ) {
          row.appendChild(
            action(
              it.stage === "needs_action" ? t("identify") : t("openResult"),
              true,
              ["data-open-result", k],
              function () {
                open(P.CS2PRO_URL + it.path);
              },
            ),
          );
        }
        li.appendChild(row);
      });
      if (!done) {
        var c = action(t("cancel"), false, ["data-cancel", op.requestId], function () {
          send({ op: "directCancel", requestId: op.requestId });
        });
        li.appendChild(c);
      }
      ul.appendChild(li);
    });
    if (importing) document.title = t("title.importing");
  }

  function offerState(o, now) {
    var st = o.state || "complete";
    if (st === "complete" && now - o.at >= OFFER_TTL_MS) return "expired";
    return st;
  }

  function time(at) {
    try {
      return new Date(at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      return "";
    }
  }

  /** Main card: what this tab is and what the player can do from here. */
  function renderStatus(url, readyCount) {
    var c = P.classify(url);
    var card = $("status");
    var actions = $("actions");
    var how = $("how");
    actions.textContent = "";
    how.hidden = true;
    $("platform").hidden = !c.platform;
    $("platform").textContent = c.platform ? LABEL[c.platform] : "";
    var readable = /^https?:\/\//.test(String(url || ""));
    var state;
    var tone = "ok";

    if (c.platform === "cs2pro") {
      // F — extension active on CS2 PRO
      state = "F";
      $("headline").textContent = t("cs2pro.active");
      $("body").textContent = t("cs2pro.body");
      actions.appendChild(
        button(t("openIntegrations"), P.INTEGRATIONS_URL, true, ["data-go", "integrations"]),
      );
      actions.appendChild(button(t("openUpload"), P.UPLOAD_URL, false, ["data-go", "upload"]));
    } else if (c.platform && c.page === "matches") {
      // A + C — recognized, compatible area
      state = "C";
      $("headline").textContent = t("here." + c.platform);
      $("body").textContent = t("rightPage");
      if (c.platform === "faceit") {
        how.textContent = readyCount ? "" : t("faceit.inRoom");
        how.hidden = !!readyCount;
      } else {
        how.textContent = t("how." + c.platform);
        how.hidden = false;
        actions.appendChild(
          action(t("findMatches"), true, ["data-direct-list", c.platform], function () {
            requestList(c.platform);
          }),
        );
      }
    } else if (c.platform) {
      // A + B — recognized, wrong page
      state = "B";
      tone = "info";
      $("headline").textContent = t("here." + c.platform);
      $("body").textContent = c.platform === "faceit" ? t("faceit.openMatch") : t("wrongPage");
      actions.appendChild(button(t("goMatches"), c.matchesUrl, true, ["data-go", "matches"]));
    } else if (!readable) {
      // E — the tab cannot be read (browser page, new tab, PDF viewer…)
      state = "E";
      tone = "warn";
      $("headline").textContent = t("na.title");
      $("body").textContent = t("na.body");
    } else {
      state = "other";
      tone = "info";
      $("headline").textContent = t("other.title");
      $("body").textContent = t("other.body");
    }
    currentPlatform = state === "C" && c.platform !== "faceit" ? c.platform : null;
    renderList(lastLists);
    card.setAttribute("data-popup-state", state);
    card.setAttribute("data-platform", c.platform || "none");
    card.setAttribute("data-tone", tone);
    $("platforms").hidden = !(state === "E" || state === "other" || state === "F");
  }

  /** FACEIT card: downloads the player made, by state (D, waiting, expired, failed). */
  function renderOffers(offers) {
    var list = $("offers");
    list.textContent = "";
    var now = Date.now();
    var rows = offers
      .filter(function (o) {
        return now - o.at < KEEP_MS;
      })
      .map(function (o) {
        return Object.assign({}, o, { state: offerState(o, now) });
      })
      .reverse();
    var ready = rows.filter(function (o) {
      return o.state === "complete";
    });
    $("faceit").hidden = !rows.length;
    $("faceit").setAttribute("data-tone", ready.length ? "ok" : rows.length ? "warn" : "ok");
    if (!rows.length) return 0;
    if (ready.length) {
      var head = document.createElement("li");
      head.className = "offer";
      var h = document.createElement("h2");
      h.textContent = t("readyTitle");
      var p = document.createElement("p");
      p.className = "body";
      p.textContent =
        ready.length === 1 ? t("faceit.ready") : t("faceit.readyMany", { n: ready.length });
      head.appendChild(h);
      head.appendChild(p);
      head.setAttribute("data-offer-summary", String(ready.length));
      list.appendChild(head);
    }
    rows.forEach(function (o) {
      var li = document.createElement("li");
      li.className = "offer";
      li.setAttribute("data-offer-state", o.state);
      var title = document.createElement("h3");
      var meta = document.createElement("p");
      meta.className = "meta";
      meta.textContent = [
        o.size ? (o.size / 1048576).toFixed(1) + " MB" : "",
        t("downloadedAt", { time: time(o.at) }),
        o.fileName,
      ]
        .filter(Boolean)
        .join(" · ");
      var actions = document.createElement("div");
      actions.className = "actions";
      if (o.state === "complete") {
        title.textContent = ""; // the card header already says "Demo pronta para análise."
        actions.appendChild(
          action(t("send"), true, ["data-send-offer", o.offerId], function () {
            var labels = {};
            labels[o.offerId] = o.fileName || "";
            startImport("faceit", [o.offerId], labels);
          }),
        );
      } else if (o.state === "in_progress") {
        title.textContent = t("faceit.waiting");
      } else if (o.state === "expired") {
        title.textContent = t("faceit.expired");
        actions.appendChild(button(t("openFaceit"), P.MATCHES_URL.faceit, false));
      } else {
        title.textContent = t("faceit.failed");
        actions.appendChild(button(t("manual"), P.UPLOAD_URL, false, ["data-go", "manual"]));
      }
      if (title.textContent) li.appendChild(title);
      li.appendChild(meta);
      if (actions.childNodes.length) li.appendChild(actions);
      list.appendChild(li);
    });
    return ready.length;
  }

  function applyStaticTexts() {
    document.documentElement.lang = locale;
    $("version").textContent = "v" + chrome.runtime.getManifest().version;
    $("foot").textContent = t("foot");
    $("platforms-label").textContent = t("platforms");
    Array.prototype.forEach.call(document.querySelectorAll("[data-open]"), function (b) {
      b.addEventListener("click", function () {
        open(P.MATCHES_URL[b.getAttribute("data-open")]);
      });
    });
  }

  chrome.storage.session.get(
    ["uiLocale", "faceitOffers", "directImports", "directLists"],
    function (r) {
      var stored = r && r.uiLocale;
      locale = I18N.resolve(stored) || I18N.resolve(navigator.language) || "en";
      t = I18N.translator(locale);
      applyStaticTexts();
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        var url = (tabs && tabs[0] && tabs[0].url) || "";
        var ready = renderOffers((r && r.faceitOffers) || []);
        lastLists = (r && r.directLists) || {};
        renderStatus(url, ready);
        renderImports((r && r.directImports) || []);
      });
    },
  );

  // Live updates while the popup is open (download finishing, offer expiring).
  chrome.storage.session.onChanged.addListener(function (changes) {
    if (changes.directImports) renderImports(changes.directImports.newValue || []);
    if (changes.directLists) renderList(changes.directLists.newValue || {});
    if (!changes.faceitOffers) return;
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var url = (tabs && tabs[0] && tabs[0].url) || "";
      var ready = renderOffers(changes.faceitOffers.newValue || []);
      renderStatus(url, ready);
    });
  });
})();
