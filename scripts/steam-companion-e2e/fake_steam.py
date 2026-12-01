"""Fake Steam / Valve replay hosts for the companion E2E (local only, never production)."""
import http.server, ssl, threading, json, urllib.parse, sys, os
MODE = os.environ.get("MODE", "ok")
WORK = os.environ["E2E_WORK"]
STEAM = "76561198000000001"
A = "http://replay183.valve.net/730/003741234567890123456_1234567890.dem.bz2"
E = "http://replay12.valve.net/730/003741234567890999999_77.dem.bz2"
def cell(map_, time, url=None):
    dl = f'<tr><td class="csgo_scoreboard_btn_gotv"><a href="{url}">Download GOTV Replay</a></td></tr>' if url else ""
    return (f'<tr><td class="val_left"><table class="csgo_scoreboard_inner_left"><tbody>'
            f'<tr><td>{map_}</td></tr><tr><td>{time}</td></tr><tr><td>Wait Time: 00:12</td></tr>'
            f'<tr><td>Match Duration: 39:05</td></tr>{dl}</tbody></table></td>'
            f'<td><table class="csgo_scoreboard_inner_right"><tr><td>x</td></tr></table></td></tr>')
PAGES = {
  ("matchhistorypremier", None): {"success": True, "html": "<table>"+cell("Premier Cache","2026-11-30 21:04:11 GMT",A)+"</table>", "continue_token": "tok2", "continue_text": "2026-11-20"},
  ("matchhistorypremier", "tok2"): {"success": True, "html": "<table>"+cell("Premier Nuke","2026-10-01 10:00:00 GMT")+"</table>"},
  ("matchhistorycompetitive", None): {"success": True, "html": "<table>"+cell("Competitive Cache","2026-11-30 21:04:11 GMT",A)+cell("Competitive Inferno","2026-11-29 18:00:00 GMT",E)+"</table>"},
  ("matchhistorywingman", None): {"success": True, "html": ""},
}
hits = []
class Steam(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        u = urllib.parse.urlparse(self.path); q = dict(urllib.parse.parse_qsl(u.query))
        hits.append(self.headers.get("Host","")+self.path)
        if u.path.startswith("/my/gcpd/730"):
            if MODE == "login":
                self.send_response(302); self.send_header("Location", "/login/home/?goto=x"); self.end_headers(); return
            target = "/id/somevanity/gcpd/730" if MODE == "vanity" else f"/profiles/{'76561198000009999' if MODE == 'mismatch' else STEAM}/gcpd/730"
            self.send_response(302); self.send_header("Location", f"{target}?{u.query}"); self.end_headers(); return
        if u.path in ("/my/", "/my") and q.get("xml") == "1":
            body = f"<profile><steamID64>{STEAM}</steamID64></profile>".encode()
            self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body); return
        if u.path.startswith("/login/"):
            body = b"<html>login</html>"
            self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body); return
        if u.path in (f"/profiles/{STEAM}/gcpd/730", "/profiles/76561198000009999/gcpd/730", "/id/somevanity/gcpd/730"):
            body = json.dumps(PAGES.get((q.get("tab"), q.get("continue_token")), {"success": True, "html": ""})).encode()
            self.send_response(200); self.send_header("Content-Type","application/json"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body); return
        self.send_response(404); self.end_headers()
class Replay(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        hits.append(self.headers.get("Host","")+self.path)
        if self.headers.get("Host","").startswith("replay183.valve.net") and self.path == "/730/003741234567890123456_1234567890.dem.bz2":
            data = bytearray(open(os.path.join(WORK, "replay.dem.bz2"),"rb").read())
            if MODE == "corrupt": data[5_000_000] ^= 0x5A
            self.send_response(200); self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data); return
        self.send_response(404); self.end_headers()
class Page(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=os.path.join(WORK, "page"), **k)
    def log_message(self, *a): pass
def serve(port, handler, tls=False):
    s = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    if tls:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctx.load_cert_chain(os.path.join(WORK, "cert.pem"), os.path.join(WORK, "key.pem"))
        s.socket = ctx.wrap_socket(s.socket, server_side=True)
    threading.Thread(target=s.serve_forever, daemon=True).start()
def start():
    serve(443, Steam, tls=True); serve(80, Replay); serve(5173, Page)
