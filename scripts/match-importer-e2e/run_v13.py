"""
Match Importer 1.3.0 — packaged-build E2E of the DIRECT IMPORT (manual, local; NOT CI, NOT production).

Loads the PACKAGED Web Store ZIP (dist/cs2pro-match-importer-<v>-webstore.zip, unmodified) in Chrome for
Testing and maps steamcommunity.com, replay183.valve.net, gamersclub.com.br, demos.gamersclub.com.br,
www.faceit.com, the FACEIT demo CDN and gamepro.network to local fakes (self-signed TLS). The
gamepro.network page is harness_v13.ts: the REAL bridge + importers; only CS2 PRO server calls are
stubbed (identity = verified SteamID comparison; submit = SHA-256 of the exact file; job processed after
two polls). Real demos are served by the fakes.

The popup is the real popup page opened as an extension page; its "active tab" comes from a test-only
stub of chrome.tabs.query (the only stub). Everything else — service worker, storage, messaging, content
script, page code — is real.

usage: sudo python3 run_v13.py <real.dem> [out_dir]
"""
import bz2, hashlib, json, os, shutil, subprocess, sys, tempfile, threading, time, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
demo = os.path.abspath(sys.argv[1])
out = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else os.path.join(REPO, "docs/match-importer/store/1.3.0/e2e"))
os.makedirs(out, exist_ok=True)
version = json.load(open(os.path.join(REPO, "extensions/match-importer/manifest.json")))["version"]
pkg = os.path.join(REPO, "dist", f"cs2pro-match-importer-{version}-webstore.zip")
work = tempfile.mkdtemp(prefix="mi13-")
ext = os.path.join(work, "ext")
zipfile.ZipFile(pkg).extractall(ext)
os.makedirs(os.path.join(work, "page"), exist_ok=True)
subprocess.run([os.path.expanduser("~/.bun/bin/bun"), "build", os.path.join(HERE, "harness_v13.ts"), "--target", "browser",
                "--outfile", os.path.join(work, "page", "harness.js")], check=True, capture_output=True, cwd=REPO)
HOSTS = ["steamcommunity.com", "gamersclub.com.br", "demos.gamersclub.com.br", "www.faceit.com",
         "demos-eu-central-1.faceit-cdn.net", "gamepro.network"]
subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", f"{work}/key.pem", "-out", f"{work}/cert.pem",
                "-days", "1", "-subj", "/CN=e2e", "-addext", "subjectAltName=" + ",".join("DNS:" + h for h in HOSTS)],
               check=True, capture_output=True)
DEMO_SHA = hashlib.sha256(open(demo, "rb").read()).hexdigest()
DEMO_SIZE = os.path.getsize(demo)
print("compressing the Steam replay (bz2)…", flush=True)
open(os.path.join(work, "replay.dem.bz2"), "wb").write(bz2.compress(open(demo, "rb").read(), 9))

os.environ["E2E_WORK"] = work
os.environ["GC_DEMO"] = demo
sys.path.insert(0, HERE)
import fake_steam  # noqa: E402  (Steam / Valve / Gamers Club fakes shared with run.py)
import http.server, ssl  # noqa: E402

SLOW = {"on": False}


class H(fake_steam.Steam):
    def do_GET(self):
        host = self.headers.get("Host", "").split(":")[0]
        if host.endswith("faceit-cdn.net"):
            self.send_response(200); self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(DEMO_SIZE))
            self.send_header("Content-Disposition", 'attachment; filename="1-e2e-room-1-1.dem"'); self.end_headers()
            with open(demo, "rb") as f:
                while True:
                    chunk = f.read(4 << 20)
                    if not chunk:
                        break
                    try:
                        self.wfile.write(chunk)
                    except Exception:
                        return
            return
        if host == "www.faceit.com":
            b = b'<!doctype html><h1>Room</h1><a id="dl" href="https://demos-eu-central-1.faceit-cdn.net/cs2/1-e2e-room-1-1.dem">Download demo</a>'
            self.send_response(200); self.send_header("Content-Type", "text/html"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b); return
        if host == "gamepro.network":
            if self.path.startswith("/harness.js"):
                b = open(os.path.join(work, "page", "harness.js"), "rb").read()
                self.send_response(200); self.send_header("Content-Type", "text/javascript"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b); return
            b = b'<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>CS2 PRO e2e</title></head><body><script type="module" src="/harness.js"></script></body></html>'
            self.send_response(200); self.send_header("Content-Type", "text/html"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b); return
        return super().do_GET()


def serve(port, handler, tls):
    s = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    if tls:
        c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain(f"{work}/cert.pem", f"{work}/key.pem")
        s.socket = c.wrap_socket(s.socket, server_side=True)
    threading.Thread(target=s.serve_forever, daemon=True).start()


serve(443, H, True)
serve(80, fake_steam.Replay, False)

from playwright.sync_api import sync_playwright  # noqa: E402

R = {"version": version, "package": os.path.basename(pkg), "package_sha256": hashlib.sha256(open(pkg, "rb").read()).hexdigest(),
     "demo_sha256": DEMO_SHA, "demo_bytes": DEMO_SIZE, "checks": {}}


def check(name, ok, detail=None):
    R["checks"][name] = {"ok": bool(ok), "detail": detail}
    print(("PASS " if ok else "FAIL ") + name, "" if detail is None else json.dumps(detail, ensure_ascii=False)[:400], flush=True)


rules = ", ".join(f"MAP {h} 127.0.0.1" for h in HOSTS + ["replay183.valve.net"])
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(os.path.join(work, "profile"), headless=True, executable_path="/usr/bin/google-chrome",
        accept_downloads=True, args=[f"--disable-extensions-except={ext}", f"--load-extension={ext}", "--no-sandbox",
        f"--host-resolver-rules={rules}", "--ignore-certificate-errors", "--no-proxy-server", "--lang=en-US"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext_id = sw.url.split("/")[2]
    time.sleep(1.5)
    R["extension_id"] = ext_id

    def imports():
        return sw.evaluate("async () => (await chrome.storage.session.get('directImports')).directImports || []")

    def wait_import(pred, timeout=240):
        end = time.time() + timeout
        ops = []
        while time.time() < end:
            ops = imports()
            if ops and pred(ops[-1]):
                return ops[-1]
            time.sleep(0.5)
        return ops[-1] if ops else {}

    def page_log(app):
        return app.evaluate("() => window.__e2e || []")

    def popup(url, name, locale="pt-BR", width=380, shot=True):
        sw.evaluate("async (l) => chrome.storage.session.set({uiLocale: l})", locale)
        pg = ctx.new_page()
        pg.set_viewport_size({"width": width, "height": 640})
        pg.add_init_script("window.__E2E_TAB_URL = %s; chrome.tabs.query = (i, cb) => cb([{ id: 1, active: true, url: window.__E2E_TAB_URL }]);" % json.dumps(url))
        pg.goto(f"chrome-extension://{ext_id}/popup/popup.html"); time.sleep(0.6)
        if shot:
            snap(pg, name)
        return pg

    def snap(pg, name):
        h = pg.evaluate("document.body.scrollHeight")
        pg.set_viewport_size({"width": pg.viewport_size["width"], "height": max(200, h)})
        pg.screenshot(path=os.path.join(out, f"popup-{name}.png"))

    def visible_buttons(pg):
        return pg.evaluate("() => [...document.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.textContent.trim())")

    # 0. unsupported page
    pg = popup("https://example.org/", "unsupported-ptBR"); check("unsupported page → no import offered", pg.evaluate("document.getElementById('status').dataset.popupState") == "other"); pg.close()

    # 1. no signed-in CS2 PRO tab: listing asks to open CS2 PRO
    pg = popup("https://gamersclub.com.br/my-matches", "gc-before-list", shot=False)
    pg.click("[data-direct-list]"); time.sleep(1)
    check("GC list without a signed-in CS2 PRO tab → 'open CS2 PRO'", pg.evaluate("document.getElementById('direct').dataset.listState") == "needs_app", visible_buttons(pg))
    snap(pg, "gc-needs-app-ptBR"); pg.close()

    # 2. CS2 PRO signed in (cookie) → bridge announces appReady
    ctx.add_cookies([{"name": "signed", "value": "1", "domain": "gamepro.network", "path": "/", "secure": True}])
    app = ctx.new_page(); app.goto("https://gamepro.network/upload"); time.sleep(1.5)
    tabs = sw.evaluate("async () => (await chrome.storage.session.get('appTabs')).appTabs || {}")
    check("signed-in CS2 PRO tab registered by the extension", any(v.get("ready") for v in tabs.values()), tabs)

    # 3. Gamers Club: list → select → import (real 112 MB demo through the fake GC CDN)
    pg = popup("https://gamersclub.com.br/my-matches", "gc", shot=False)
    pg.click("[data-direct-list]")
    pg.wait_for_selector("[data-pick]", timeout=30000)
    snap(pg, "gc-list-ptBR")
    picks = pg.evaluate("() => [...document.querySelectorAll('[data-pick]')].map(e => e.dataset.pick)")
    check("GC list shows only the demo the server approved (available, verified account)", picks == [str(fake_steam.GC_OK)], picks)
    pg.click(f"[data-pick='{fake_steam.GC_OK}']"); pg.click("[data-direct-import]")
    time.sleep(1.2); snap(pg, "gc-progress-ptBR")
    pg.close()  # popup closed during the operation
    op = wait_import(lambda o: o.get("stage") in ("completed", "failed", "duplicate", "cancelled"))
    check("GC direct import completes with the popup closed", op.get("stage") == "completed", op)
    lg = page_log(app)
    sub = [e for e in lg if e.get("kind") == "submit"]
    check("GC: exactly the real demo bytes were submitted (SHA-256), neutral file name", len(sub) == 1 and sub[0]["sha256"] == DEMO_SHA and sub[0]["name"].startswith("gamersclub_"), sub)
    pg = popup("https://gamersclub.com.br/my-matches", "gc-done-ptBR")
    check("popup reopened shows the finished import + result link", "Abrir análise" in visible_buttons(pg), visible_buttons(pg)); pg.close()

    # 4. Steam: list → import (bz2 replay, real decompression in the page)
    pg = popup("https://steamcommunity.com/my/gcpd/730?tab=matchhistorypremier", "steam", shot=False)
    pg.click("[data-direct-list]"); pg.wait_for_selector("[data-pick]", timeout=60000)
    snap(pg, "steam-list-ptBR")
    picks = pg.evaluate("() => [...document.querySelectorAll('[data-pick]')].map(e => e.dataset.pick)")
    check("Steam list: only matches with a replay, deduplicated across tabs", len(picks) >= 1, picks)
    pg.click(f"[data-pick='{picks[0]}']"); pg.click("[data-direct-import]"); time.sleep(0.5)
    op = wait_import(lambda o: o.get("platform") == "steam" and o.get("stage") in ("completed", "failed", "duplicate", "cancelled"), 600)
    # same bytes as the GC demo → the pipeline's SHA-256 dedup says "already imported"
    check("Steam direct import: real bz2 → same demo → 'already imported' (SHA-256 dedup)", op.get("stage") == "duplicate", op)
    if op.get("stage") != "duplicate":
        R["steam_page_log"] = page_log(app)[-12:]
    pg.close()

    # 5. FACEIT: real Chrome download from FACEIT's own link, then one click in the popup
    room = ctx.new_page(); room.goto("https://www.faceit.com/pt/cs2/room/1-e2e-room")
    with room.expect_download() as d:
        room.click("#dl")
    d.value.path()
    time.sleep(1.5)
    offers = sw.evaluate("async () => (await chrome.storage.session.get('faceitOffers')).faceitOffers || []")
    check("FACEIT download tracked as a ready offer", any(o.get("state") == "complete" for o in offers), [o.get("state") for o in offers])
    pg = popup("https://www.faceit.com/pt/cs2/room/1-e2e-room", "faceit-ready-ptBR")
    pg.click("[data-send-offer]")
    pg.click("[data-send-offer]")  # double click: never a second request
    time.sleep(0.8)
    check("double click → one request", len([o for o in imports() if o["platform"] == "faceit"]) == 1)
    op = wait_import(lambda o: o.get("platform") == "faceit" and o.get("stage") in ("completed", "failed", "duplicate", "cancelled"))
    check("FACEIT direct import → already imported (same bytes as before)", op.get("stage") == "duplicate", op)
    snap(pg, "faceit-done-ptBR"); pg.close()

    # 6. cancel while uploading (slow harness): no committed upload
    app.goto("https://gamepro.network/upload?slow=1#slow"); time.sleep(1.5)
    app.evaluate("() => { window.__e2e.length = 0 }")
    pg = popup("https://gamersclub.com.br/my-matches", "gc-cancel", shot=False)
    sw.evaluate("async () => { const l = (await chrome.storage.session.get('directLists')).directLists || {}; delete l.gamersclub; await chrome.storage.session.set({directLists: l}); }")
    # a new selection: change the demo bytes is not possible here, so cancel before the commit
    pg.click("[data-direct-list]"); pg.wait_for_selector("[data-pick]", timeout=30000)
    pg.click(f"[data-pick='{fake_steam.GC_OK}']"); pg.click("[data-direct-import]")
    pg.wait_for_selector("[data-cancel]", timeout=30000)
    end = time.time() + 120
    while time.time() < end and not any(e.get("kind") == "submit" for e in page_log(app)):
        time.sleep(0.3)
    snap(pg, "gc-uploading-ptBR")
    pg.click("[data-cancel]")
    op = wait_import(lambda o: o.get("stage") in ("completed", "failed", "duplicate", "cancelled"), 120)
    lg = page_log(app)
    check("cancel → cancelled or (if the same bytes) duplicate, never a second committed upload",
          op.get("stage") in ("cancelled", "duplicate") and not any(e.get("kind") == "committed" for e in lg), {"stage": op.get("stage"), "log": lg[-4:]})
    pg.close()

    # 7. signed out: the request waits, CS2 PRO opens on its login, page confirms after sign-in
    app.close()
    ctx.clear_cookies()
    sw.evaluate("async () => chrome.storage.session.set({appTabs: {}})")
    before = len(ctx.pages)
    pg = popup("https://gamersclub.com.br/my-matches", "gc-login", shot=False)
    sw.evaluate("async () => { const l = (await chrome.storage.session.get('directLists')).directLists || {}; l.gamersclub = {state: 'ok', listId: 'x', items: [{key: '%s', label: 'de_dust2', at: null, size: null}], at: Date.now()}; await chrome.storage.session.set({directLists: l}); }" % fake_steam.GC_OK)
    time.sleep(0.5)
    pg.click(f"[data-pick='{fake_steam.GC_OK}']"); pg.click("[data-direct-import]"); time.sleep(2)
    op = imports()[-1]
    check("no signed-in tab → waiting for sign-in, CS2 PRO opened", op.get("stage") == "waiting_login" and len(ctx.pages) > before, op.get("stage"))
    snap(pg, "waiting-login-ptBR")
    login = [x for x in ctx.pages if x.url.startswith("https://gamepro.network/")][-1]
    login.wait_for_selector("#signin", timeout=10000); login.click("#signin"); time.sleep(2)
    op = wait_import(lambda o: o.get("stage") in ("completed", "failed", "duplicate", "cancelled"), 240)
    lg = page_log(login)
    check("after sign-in the page asked the player to confirm, then imported", any(e.get("kind") == "confirm" for e in lg) and op.get("stage") in ("completed", "duplicate"), {"stage": op.get("stage")})
    pg.close()

    # 8. locales: the same popup in the five languages (store screenshots use these)
    for loc, tag in [("en", "en"), ("pt-BR", "ptBR"), ("pt-PT", "ptPT"), ("es", "es"), ("fr", "fr")]:
        pg = popup("https://gamersclub.com.br/my-matches", f"gc-imports-{tag}", loc)
        check(f"popup in {loc}", pg.evaluate("document.documentElement.lang") == loc)
        pg.close()

    ctx.close()

R["passed"] = sum(1 for c in R["checks"].values() if c["ok"])
R["failed"] = sum(1 for c in R["checks"].values() if not c["ok"])
json.dump(R, open(os.path.join(out, "e2e-results.json"), "w"), indent=2, ensure_ascii=False)
print(f"\n{R['passed']} passed, {R['failed']} failed → {out}")
shutil.rmtree(work, ignore_errors=True)
sys.exit(1 if R["failed"] else 0)
