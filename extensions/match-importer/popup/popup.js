/*
 * CS2 PRO — Match Importer · popup (1.2.0). Shows what the extension can do on the ACTIVE tab, from
 * its URL only (activeTab), plus the FACEIT downloads the player made. It never uploads: every
 * "send" opens the CS2 PRO page (/upload?import=…), where the player confirms with a click and the
 * normal upload pipeline runs.
 *
 * States: A recognized platform · B wrong page · C import area · D demo ready · E unavailable ·
 * F CS2 PRO (extension active).
 */
(function () {
  var P = self.CS2PRO_PAGES;
  var I18N = self.CS2PRO_I18N;
  var OFFER_TTL_MS = 15 * 60 * 1000;
  var KEEP_MS = 60 * 60 * 1000;
  var LABEL = { steam: "Steam", gamersclub: "Gamers Club", faceit: "FACEIT", cs2pro: "CS2 PRO" };
  var t = I18N.translator("en");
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
          button(t("importOnCs2pro"), P.importUrl(c.platform), true, ["data-go", "import"]),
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
          button(t("send"), P.importUrl("faceit", o.offerId), true, ["data-send-offer", o.offerId]),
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

  chrome.storage.session.get(["uiLocale", "faceitOffers"], function (r) {
    var stored = r && r.uiLocale;
    locale = I18N.resolve(stored) || I18N.resolve(navigator.language) || "en";
    t = I18N.translator(locale);
    applyStaticTexts();
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var url = (tabs && tabs[0] && tabs[0].url) || "";
      var ready = renderOffers((r && r.faceitOffers) || []);
      renderStatus(url, ready);
    });
  });

  // Live updates while the popup is open (download finishing, offer expiring).
  chrome.storage.session.onChanged.addListener(function (changes) {
    if (!changes.faceitOffers) return;
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var url = (tabs && tabs[0] && tabs[0].url) || "";
      var ready = renderOffers(changes.faceitOffers.newValue || []);
      renderStatus(url, ready);
    });
  });
})();
