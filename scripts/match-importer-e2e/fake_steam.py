"""Fake Steam / Valve replay / Gamers Club hosts for the Match Importer E2E (local only, never production).

Gamers Club answers reproduce the shapes observed on gamersclub.com.br on 2026-12-02; the demo served is a
real Gamers Club demo passed by run.py (GC_DEMO)."""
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
GC_ME = 2846216
GC_OK, GC_OLD = 28390000, 28291656
GC_FILE = "2026-11-29__2106__1__28390000__de_dust2__team-mohamed__vs__team-dgp.dem"

def send_json(h, obj, status=200):
    body = json.dumps(obj).encode()
    h.send_response(status); h.send_header("Content-Type", "application/json"); h.send_header("Content-Length", str(len(body))); h.end_headers(); h.wfile.write(body)

def gamersclub(h, u):
    p = u.path
    if p == "/api/v1/user/me":
        if MODE == "gc_login": return send_json(h, {"message": "Unauthorized"}, 401)
        return send_json(h, {"id": GC_ME, "nick": "THG", "email": "private@example.com", "name": "Private Name", "country": "BR",
                             "steamid": "76561198000009999" if MODE == "gc_mismatch" else STEAM})
    if p == f"/api/box/init/{GC_ME}":
        return send_json(h, {"loggedUser": {"id": GC_ME}, "lastMatches": [{"id": GC_OK, "map": "de_dust2", "type": "lobby"}, {"id": GC_OLD, "map": "de_cache", "type": "lobby"}]})
    if p.startswith("/players/get_playerLobbyResults/"):
        return send_json(h, {"success": True, "lista": [{"idlobby_game": GC_OK}], "pagination": {"current_page": "1", "pages_total": 1, "total": "1"}})
    if p == f"/lobby/match/{GC_OK}/1":
        return send_json(h, {"success": True, "data": "29/11/2026 18:01", "demoAvailable": True, "jogos": {"map_name": "de_dust2", "demo": GC_FILE}})
    if p == f"/lobby/match/{GC_OLD}/1":
        return send_json(h, {"success": True, "data": "13/11/2026 01:39", "demoAvailable": False, "jogos": {"map_name": "de_cache", "demo": "old.dem"}})
    if p.startswith("/lobby/demoDownload/"):
        return send_json(h, {"success": True, "message": None, "demo": f"https://demos.gamersclub.com.br/{GC_FILE}"})
    if p == "/404":
        body = b"<html>404</html>"; h.send_response(200); h.send_header("Content-Length", str(len(body))); h.end_headers(); h.wfile.write(body); return
    h.send_response(404); h.end_headers()

def gc_demo(h, u):
    if u.path != f"/{GC_FILE}":
        h.send_response(302); h.send_header("Location", "https://gamersclub.com.br/404"); h.end_headers(); return
    if MODE == "gc_expired":
        h.send_response(302); h.send_header("Location", "https://gamersclub.com.br/404"); h.end_headers(); return
    data = open(os.environ["GC_DEMO"], "rb").read()
    h.send_response(200); h.send_header("Content-Type", "application/octet-stream"); h.send_header("Content-Length", str(len(data))); h.end_headers()
    if MODE == "gc_interrupted":
        h.wfile.write(data[:5_000_000]); h.wfile.flush(); h.close_connection = True
        try: h.connection.shutdown(2)
        except Exception: pass
        return
    h.wfile.write(data)

class Steam(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        host = self.headers.get("Host", "").split(":")[0]
        if host == "gamersclub.com.br":
            hits.append(host + self.path); return gamersclub(self, urllib.parse.urlparse(self.path))
        if host == "demos.gamersclub.com.br":
            hits.append(host + self.path); return gc_demo(self, urllib.parse.urlparse(self.path))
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
