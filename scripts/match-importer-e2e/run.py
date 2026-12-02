"""
Match Importer E2E (manual, local; NOT CI, NOT production).

Loads the REAL unpacked extension (extensions/steam-companion) in Chromium, points Steam/Valve
hostnames at local fakes (fake_steam.py), and runs the REAL page code (companion.ts → acquire.ts →
bunzip2.ts) from a localhost page. The replay served is a real CS2 demo you pass in, bzip2-compressed
here; the submitted file's SHA-256 must equal the original.

usage: python3 run.py <real.dem> [ok|mismatch|login|corrupt|vanity|gc_ok|gc_mismatch|gc_expired|gc_interrupted|gc_login]
(gc_* modes serve <real.dem> as the Gamers Club demo, uncompressed, as Gamers Club does)
needs: python playwright + a Chromium, bun (bundles harness.ts), openssl, root (ports 80/443).
"""
import bz2, hashlib, json, os, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
demo, mode = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "ok")
work = tempfile.mkdtemp(prefix="steam-e2e-")
os.environ["E2E_WORK"], os.environ["MODE"] = work, mode
os.environ["GC_DEMO"] = os.path.abspath(demo)
os.makedirs(os.path.join(work, "page"))
raw = open(demo, "rb").read()
if not mode.startswith("gc_"):
    open(os.path.join(work, "replay.dem.bz2"), "wb").write(bz2.compress(raw, 9))
subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", os.path.join(work, "key.pem"),
                "-out", os.path.join(work, "cert.pem"), "-days", "1", "-subj", "/CN=steamcommunity.com",
                "-addext", "subjectAltName=DNS:steamcommunity.com,DNS:login.steampowered.com,DNS:gamersclub.com.br,DNS:demos.gamersclub.com.br"], check=True, capture_output=True)
subprocess.run(["bun", "build", os.path.join(HERE, "harness_gc.ts" if mode.startswith("gc_") else "harness.ts"), "--target", "browser",
                "--outfile", os.path.join(work, "page", "harness.js")], check=True, capture_output=True)
open(os.path.join(work, "page", "index.html"), "w").write('<!doctype html><script type="module" src="/harness.js"></script>')

sys.path.insert(0, HERE)
import fake_steam  # noqa: E402
fake_steam.start()
from playwright.sync_api import sync_playwright  # noqa: E402

# The published manifest never runs on localhost; the harness patches its own copy to do so.
ext = os.path.join(work, "ext")
shutil.copytree(os.path.join(REPO, "extensions", "match-importer"), ext)
_mf = json.load(open(os.path.join(ext, "manifest.json")))
_mf["content_scripts"][0]["matches"].append("http://localhost/*")
json.dump(_mf, open(os.path.join(ext, "manifest.json"), "w"))
rules = ", ".join(f"MAP {h} 127.0.0.1" for h in ["steamcommunity.com", "login.steampowered.com", "replay183.valve.net", "replay12.valve.net", "evil.example", "gamersclub.com.br", "demos.gamersclub.com.br"])
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(os.path.join(work, "profile"), headless=True, channel="chromium", args=[
        f"--disable-extensions-except={ext}", f"--load-extension={ext}", f"--host-resolver-rules={rules}",
        "--ignore-certificate-errors", "--no-proxy-server"])
    page = ctx.new_page()
    page.goto("http://localhost:5173/index.html")
    page.wait_for_function("window.__result !== undefined", timeout=300000)
    res = page.evaluate("window.__result")
    ctx.close()
res["mode"] = mode
res["expectedSha256"] = hashlib.sha256(raw).hexdigest()
res["serverHits"] = fake_steam.hits
print(json.dumps(res, indent=1))
shutil.rmtree(work, ignore_errors=True)
