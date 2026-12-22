import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parent
CONFIG = ROOT / "admin.json"
ADMIN_PASSWORD = os.environ.get("NV_CASINO_ADMIN_PASSWORD")
if not ADMIN_PASSWORD:
    raise RuntimeError("NV_CASINO_ADMIN_PASSWORD is required.")
VALID_MODES = {"normal", "lucky", "unlucky"}
write_lock = threading.Lock()


class CasinoHandler(SimpleHTTPRequestHandler):
    def __init__( *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def json_response(self, status, payload):
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def read_json_body(self):
        length = int(self.headers.get("Content-Length", "0"))
        return json.loads(self.rfile.read(length) or b"{}")

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/admin.json":
            try:
                payload = json.loads(CONFIG.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                payload = {"mode": "normal"}
            self.json_response(200, payload)
            return
        super().do_GET()

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path not in {"/api/admin/login", "/api/admin-mode"}:
            self.json_response(404, {"error": "Not found"})
            return

        try:
            body = self.read_json_body()
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.json_response(400, {"error": "Invalid JSON"})
            return

        if body.get("password") != ADMIN_PASSWORD:
            self.json_response(401, {"error": "Incorrect passphrase"})
            return

        if path == "/api/admin/login":
            self.json_response(200, {"ok": True})
            return

        mode = body.get("mode")
        if mode not in VALID_MODES:
            self.json_response(400, {"error": "Invalid mode"})
            return

        with write_lock:
            temporary = CONFIG.with_suffix(".json.tmp")
            temporary.write_text(json.dumps({"mode": mode}, separators=(",", ":")) + "\n", encoding="utf-8")
            temporary.replace(CONFIG)
        self.json_response(200, {"mode": mode})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8765"))
    server = ThreadingHTTPServer(("0.0.0.0", port), CasinoHandler)
    print(f"Serving Noir & Velvet at http://localhost:{port}")
    server.serve_forever()
