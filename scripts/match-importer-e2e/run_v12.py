"""
Match Importer 1.2.0 — packaged-build E2E (manual, local; NOT CI, NOT production).

Loads the PACKAGED Web Store ZIP (dist/cs2pro-match-importer-<v>-webstore.zip, unmodified) in Chromium and
points steamcommunity.com, gamersclub.com.br, www.faceit.com, the FACEIT demo CDN and gamepro.network at a
local fake (self-signed TLS). Checks, with the real service worker:
  1. toolbar badge/title per tab: compatible page (✓), other page, SPA route change, CS2 PRO;
  2. CS2 PRO language relayed by the content script (<html lang="fr"> → French titles);
  3. FACEIT: a real download of a real demo through Chrome (FACEIT-like room page → CDN link):
     in_progress (amber "…") → complete (lime "1") → offered to CS2 PRO; cancelled downloads forgotten;
  4. popup states (A–F, ready/waiting/expired/failed) rendered from the real popup files, screenshotted;
  5. "Enviar demo para análise" opens https://gamepro.network/upload?import=faceit&offer=<id>.
The popup is opened as an extension page, so its "active tab" is supplied by a test-only stub of
chrome.tabs.query (the only stub; storage, i18n, classifier and offers are real).

usage: python3 run_v12.py <real.dem> [out_dir]
"""
import hashlib, http.server, json, os, shutil, socketserver, ssl, subprocess, sys, tempfile, threading, time, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
demo = os.path.abspath(sys.argv[1])
out = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else os.path.join(REPO, "docs/match-importer/store/1.2.0/e2e"))
os.makedirs(out, exist_ok=True)
version = json.load(open(os.path.join(REPO, "extensions/match-importer/manifest.json")))["version"]
pkg = os.path.join(REPO, "dist", f"cs2pro-match-importer-{version}-webstore.zip")
work = tempfile.mkdtemp(prefix="mi12-")
ext = os.path.join(work, "ext")
zipfile.ZipFile(pkg).extractall(ext)
HOSTS = ["steamcommunity.com", "gamersclub.com.br", "www.faceit.com", "demos-eu-central-1.faceit-cdn.net", "gamepro.network"]
subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", f"{work}/key.pem", "-out", f"{work}/cert.pem",
                "-days", "1", "-subj", "/CN=e2e", "-addext", "subjectAltName=" + ",".join("DNS:" + h for h in HOSTS)],
               check=True, capture_output=True)
DEMO_SIZE = os.path.getsize(demo)
SLOW = {"on": True}
hits = []


class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def html(self, body, lang="en"):
        b = f'<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><title>e2e</title></head><body>{body}</body></html>'.encode()
        self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        host = self.headers.get("Host", "").split(":")[0]
        hits.append(f"{host}{self.path.split('?')[0]}")
        if host.endswith("faceit-cdn.net"):
            if "gone" in self.path:
                self.send_response(404); self.end_headers(); return
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(DEMO_SIZE))
            self.send_header("Content-Disposition", 'attachment; filename="1-e2e-room-1-1.dem"')
            self.end_headers()
            with open(demo, "rb") as f:
                first = True
                while True:
                    chunk = f.read(4 << 20)
                    if not chunk:
                        break
                    try:
                        self.wfile.write(chunk)
                    except Exception:
                        return
                    if first and SLOW["on"]:
                        time.sleep(4)  # keeps the download "in progress" long enough to observe
                        first = False
            return
        if host == "www.faceit.com":
            return self.html('<h1>Room</h1><a id="dl" href="https://demos-eu-central-1.faceit-cdn.net/cs2/1-e2e-room-1-1.dem">Download demo</a>')
        if host == "gamepro.network":
            return self.html("<h1>CS2 PRO (fake)</h1>", lang="fr")
        return self.html(f"<h1>{host}{self.path}</h1>")


class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


srv = S(("127.0.0.1", 443), H)
c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain(f"{work}/cert.pem", f"{work}/key.pem")
srv.socket = c.wrap_socket(srv.socket, server_side=True)
threading.Thread(target=srv.serve_forever, daemon=True).start()

from playwright.sync_api import sync_playwright  # noqa: E402

R = {"version": version, "package": os.path.basename(pkg), "package_sha256": hashlib.sha256(open(pkg, "rb").read()).hexdigest(), "checks": {}}


def check(name, ok, detail=None):
    R["checks"][name] = {"ok": bool(ok), "detail": detail}
    print(("PASS " if ok else "FAIL ") + name, "" if detail is None else json.dumps(detail, ensure_ascii=False)[:300])


rules = ", ".join(f"MAP {h} 127.0.0.1" for h in HOSTS)
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(os.path.join(work, "profile"), headless=True, channel="chromium",
        accept_downloads=True, args=[f"--disable-extensions-except={ext}", f"--load-extension={ext}",
        f"--host-resolver-rules={rules}", "--ignore-certificate-errors", "--no-proxy-server", "--lang=en-US"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext_id = sw.url.split("/")[2]
    time.sleep(1.5)  # let the freshly installed worker finish starting (events before that are dropped)
    R["extension_id"] = ext_id

    def badge(tab_id):
        return sw.evaluate("""async (id) => ({text: await chrome.action.getBadgeText({tabId: id}),
            title: await chrome.action.getTitle({tabId: id}),
            color: await chrome.action.getBadgeBackgroundColor({tabId: id})})""", tab_id)

    def wait_badge(get_id, pred, timeout=8):
        end = time.time() + timeout
        b = None
        while time.time() < end:
            tid_ = get_id()
            b = badge(tid_) if tid_ is not None else None
            if b and pred(b):
                return b
            time.sleep(0.25)
        return b or {}

    def tab_id_of(url_prefix):
        return sw.evaluate("async (u) => (await chrome.tabs.query({})).find(t => (t.url||'').startsWith(u))?.id", url_prefix)

    # 1. badge/title per tab
    t1 = ctx.new_page(); t1.goto("https://steamcommunity.com/my/gcpd/730?tab=matchhistorypremier"); time.sleep(1)
    b = wait_badge(lambda: tab_id_of("https://steamcommunity.com/"), lambda b: b["text"] == "✓")
    tid = tab_id_of("https://steamcommunity.com/")
    check("steam matches page → ✓ + title", b.get("text") == "✓" and b.get("title") == "Steam: matches area found", b)
    t1.evaluate("history.pushState({}, '', '/id/someone')"); time.sleep(1)
    b = wait_badge(lambda: tid, lambda b: b["text"] == ""); check("SPA route change → title updates, ✓ removed", b["text"] == "" and b["title"] == "Steam: open the matches page", b)
    t2 = ctx.new_page(); t2.goto("https://gamersclub.com.br/my-matches"); time.sleep(1)
    b = wait_badge(lambda: tab_id_of("https://gamersclub.com.br/"), lambda b: b["text"] == "✓"); check("Gamers Club my-matches → ✓", b["text"] == "✓", b)

    # 2. CS2 PRO language relay (fake page has <html lang="fr">)
    t3 = ctx.new_page(); t3.goto("https://gamepro.network/"); time.sleep(1.5)
    loc = sw.evaluate("async () => (await chrome.storage.session.get('uiLocale')).uiLocale")
    check("CS2 PRO <html lang> relayed to the extension", loc == "fr", loc)
    t2.goto("https://gamersclub.com.br/"); time.sleep(1)
    b = wait_badge(lambda: tab_id_of("https://gamersclub.com.br/"), lambda b: b["title"].startswith("Gamers Club :")); check("titles follow the CS2 PRO language", b["title"] == "Gamers Club : ouvrez la page des matchs", b)
    titles = []
    for _ in range(30):
        titles = sw.evaluate("async () => Promise.all((await chrome.tabs.query({})).filter(t => !t.url).map(async t => chrome.action.getTitle({tabId: t.id})))")
        if "CS2 PRO : extension active" in titles:
            break
        time.sleep(0.25)
    check("CS2 PRO tab title (no URL access: announced by the content script)", "CS2 PRO : extension active" in titles, titles)

    # 3. FACEIT: real download through Chrome
    room = ctx.new_page(); room.goto("https://www.faceit.com/en/cs2/room/1-e2e-room")
    with room.expect_download(timeout=600000) as dl_info:
        room.click("#dl")
    seen_progress = None
    for _ in range(40):
        offers = sw.evaluate("async () => (await chrome.storage.session.get('faceitOffers')).faceitOffers || []")
        if offers and offers[-1]["state"] == "in_progress":
            seen_progress = {"offers": offers, "badge": sw.evaluate("async () => chrome.action.getBadgeText({})")}
            break
        time.sleep(0.2)
    check("download in progress → state in_progress + amber '…'", seen_progress and seen_progress["badge"] == "…",
          seen_progress and {"state": seen_progress["offers"][-1]["state"], "badge": seen_progress["badge"]})
    dl = dl_info.value
    path = dl.path()
    sha_dl = hashlib.sha256(open(path, "rb").read()).hexdigest()
    check("the player's download is the real demo, byte for byte", sha_dl == hashlib.sha256(open(demo, "rb").read()).hexdigest(), {"bytes": os.path.getsize(path)})
    done = None
    for _ in range(100):
        offers = sw.evaluate("async () => (await chrome.storage.session.get('faceitOffers')).faceitOffers || []")
        if offers and offers[-1]["state"] == "complete":
            done = offers[-1]; break
        time.sleep(0.2)
    g = sw.evaluate("async () => ({text: await chrome.action.getBadgeText({}), title: await chrome.action.getTitle({})})")
    check("download complete → state complete + lime badge '1'", done is not None and g["text"] == "1", {"badge": g, "size": done and done.get("size")})
    seen = t3.evaluate("""() => new Promise((res) => {
        const id = 'e2e-' + Math.random();
        addEventListener('message', (e) => { if (e.data && e.data.ns === 'cs2pro-steam-companion' && e.data.dir === 'res' && e.data.id === id) res(e.data); });
        postMessage({ns: 'cs2pro-steam-companion', dir: 'req', id, op: 'faceitOffers'}, location.origin);
    })""")
    keys = sorted(seen["offers"][0].keys()) if seen.get("offers") else None
    check("CS2 PRO page sees the offer (no URL, no download id)", keys == ["at", "fileName", "offerId", "size"], keys)
    offer_id = done and done["offerId"]

    # a cancelled download is forgotten
    SLOW["on"] = True
    room.evaluate("document.getElementById('dl').href = 'https://demos-eu-central-1.faceit-cdn.net/cs2/1-e2e-cancel-1-1.dem'")
    with room.expect_download(timeout=60000) as d2:
        room.click("#dl")
    time.sleep(0.8)
    d2.value.cancel(); time.sleep(1.5)
    offers = sw.evaluate("async () => (await chrome.storage.session.get('faceitOffers')).faceitOffers || []")
    check("cancelled download is forgotten", [o["state"] for o in offers] == ["complete"], [o["state"] for o in offers])

    # 4. popup states (real popup files; active tab URL supplied by the stub)
    def popup(url, name, locale=None, offers=None, width=360):
        sw.evaluate("async (o) => { if (o.loc) await chrome.storage.session.set({uiLocale: o.loc}); if (o.offers) await chrome.storage.session.set({faceitOffers: o.offers}); }",
                    {"loc": locale, "offers": offers})
        pg = ctx.new_page()
        pg.set_viewport_size({"width": width, "height": 600})
        pg.add_init_script("window.__E2E_TAB_URL = %s; const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = (i, cb) => cb([{ id: 1, active: true, url: window.__E2E_TAB_URL }]);" % json.dumps(url))
        pg.goto(f"chrome-extension://{ext_id}/popup/popup.html"); time.sleep(0.6)
        st = pg.evaluate("() => ({state: document.getElementById('status').dataset.popupState, headline: document.getElementById('headline').textContent, body: document.getElementById('body').textContent, offers: [...document.querySelectorAll('[data-offer-state]')].map(e => e.dataset.offerState), buttons: [...document.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.textContent.trim())})")
        h = pg.evaluate("document.body.scrollHeight")
        pg.set_viewport_size({"width": width, "height": h})
        pg.screenshot(path=os.path.join(out, f"popup-{name}.png"))
        return pg, st

    real_offers = sw.evaluate("async () => (await chrome.storage.session.get('faceitOffers')).faceitOffers")
    pg, st = popup("https://steamcommunity.com/my/gcpd/730?tab=matchhistorypremier", "steam-matches-ptBR", "pt-BR", [])
    check("popup C (Steam, área de partidas) pt-BR", st["state"] == "C" and st["headline"] == "Você está na Steam." and st["body"] == "Encontramos uma área compatível com importação de demos." and "Importar no CS2 PRO" in st["buttons"], st); pg.close()
    pg, st = popup("https://gamersclub.com.br/", "gc-wrong-page-ptBR")
    check("popup B (GC, página errada)", st["state"] == "B" and st["body"] == "Para importar suas demos, acesse a página de partidas da plataforma." and "Acessar partidas" in st["buttons"], st); pg.close()
    pg, st = popup("https://www.faceit.com/pt/players/x", "faceit-other-ptBR")
    check("popup B (FACEIT, fora de uma partida)", st["state"] == "B" and st["body"] == "Abra uma partida e baixe a demo pelo botão oficial da FACEIT.", st); pg.close()
    pg, st = popup("https://www.faceit.com/pt/cs2/room/1-e2e-room", "faceit-ready-ptBR", offers=real_offers)
    check("popup D (FACEIT, demo pronta)", st["offers"] == ["complete"] and "Enviar demo para análise" in st["buttons"], st)
    with ctx.expect_page() as newp:
        pg.click("[data-send-offer]")
    opened = newp.value; opened.wait_for_load_state()
    check("send opens CS2 PRO /upload with platform + offer", opened.url == f"https://gamepro.network/upload?import=faceit&offer={offer_id}", opened.url)
    opened.close()
    now = sw.evaluate("Date.now()")
    states = [dict(real_offers[0], offerId="w", downloadId=901, state="in_progress", at=now - 5000),
              dict(real_offers[0], offerId="x", downloadId=902, state="complete", at=now - 16 * 60 * 1000),
              dict(real_offers[0], offerId="f", downloadId=903, state="failed", at=now - 60000)]
    pg, st = popup("https://www.faceit.com/pt/cs2/room/1-e2e-room", "faceit-states-ptBR", "pt-BR", states)
    check("popup: aguardando / expirada / falha (envio manual)", sorted(st["offers"]) == ["expired", "failed", "in_progress"] and "Enviar arquivo manualmente" in st["buttons"], st); pg.close()
    pg, st = popup("https://gamepro.network/upload", "cs2pro-ptBR", "pt-BR", [])
    check("popup F (CS2 PRO, extensão ativa)", st["state"] == "F" and "Abrir integrações" in st["buttons"], st); pg.close()
    pg, st = popup("chrome://newtab/", "unavailable-ptBR")
    check("popup E (aba indisponível)", st["state"] == "E", st); pg.close()
    for loc in ["en", "es", "fr", "pt-PT"]:
        pg, st = popup("https://www.faceit.com/en/cs2/room/1-e2e-room", f"faceit-ready-{loc}", loc, real_offers)
        check(f"popup {loc}", st["offers"] == ["complete"] and st["headline"], st["headline"]); pg.close()
    ctx.close()

R["server_hits"] = sorted(set(hits))
check("the extension never contacted FACEIT pages or any non-CDN FACEIT host",
      not [h for h in hits if h.startswith("www.faceit.com/api") or "faceit.com/api" in h], R["server_hits"])
R["passed"] = all(v["ok"] for v in R["checks"].values())
json.dump(R, open(os.path.join(out, "result.json"), "w"), indent=1, ensure_ascii=False)
print("ALL PASS" if R["passed"] else "SOME FAILED")
srv.shutdown()
shutil.rmtree(work, ignore_errors=True)
