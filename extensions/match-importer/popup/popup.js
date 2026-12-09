/* CS2 PRO — Match Importer · popup: shows the active tab's platform and supported platforms. */
(function () {
  var A = self.CS2PRO_ALLOWLIST;
  var adapters = self.CS2PRO_ADAPTERS || {};
  var LABEL = { steam: "Steam", gamersclub: "Gamers Club", faceit: "FACEIT" };
  var HINT = {
    steam:
      "Partidas Steam: abra o CS2 PRO em Contas Conectadas e use “Buscar demos”. Esteja logado na Steam neste navegador.",
    gamersclub:
      "Partidas Gamers Club: abra o CS2 PRO em Contas Conectadas e use “Importar demos da GC”. Demos ficam 7 dias na GC.",
    faceit:
      "Partidas FACEIT: baixe a demo pelo botão da própria FACEIT; depois, no CS2 PRO (Contas Conectadas), use “Enviar demo da FACEIT”.",
    cs2pro: "CS2 PRO aberto — a extensão está ativa nesta aba.",
    other: "Abra a Steam, a Gamers Club, a FACEIT ou o CS2 PRO.",
  };

  document.getElementById("version").textContent = "v" + chrome.runtime.getManifest().version;
  var list = document.getElementById("platforms");
  Object.keys(adapters).forEach(function (id) {
    var li = document.createElement("li");
    var name = document.createElement("span");
    name.textContent = adapters[id].label;
    var state = document.createElement("span");
    state.textContent = "suportada";
    li.appendChild(name);
    li.appendChild(state);
    list.appendChild(li);
  });

  chrome.storage.session.get("faceitOffers", function (r) {
    var now = Date.now();
    var offers = ((r && r.faceitOffers) || []).filter(function (o) {
      return now - o.at < 15 * 60 * 1000;
    });
    if (!offers.length) return;
    document.getElementById("faceit-panel").hidden = false;
    document.getElementById("faceit-offers").textContent =
      offers.length === 1
        ? "1 demo pronta para enviar"
        : offers.length + " demos prontas para enviar";
  });

  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    var url = tabs && tabs[0] && tabs[0].url;
    var platform = url ? A.platformOfPage(url) : null;
    var kind =
      platform || (url && /^https:\/\/(www\.)?gamepro\.network\//.test(url) ? "cs2pro" : "other");
    document.getElementById("current").textContent = platform
      ? LABEL[platform]
      : kind === "cs2pro"
        ? "CS2 PRO"
        : "Outro site";
    document.getElementById("hint").textContent = HINT[kind];
  });
})();
