"""Read-only viewer. Only the self-contained HTML is served, on loopback."""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PAGE = Path(__file__).with_name("index.html")


class Viewer(BaseHTTPRequestHandler):
    def send_page(self, with_body):
        if self.path.split("?", 1)[0] not in ("/", "/index.html"):
            self.send_error(404)
            return
        with PAGE.open("rb") as resource:
            content = resource.read()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if with_body:
            self.wfile.write(content)

    def do_HEAD(self):
        self.send_page(False)

    def do_GET(self):
        self.send_page(True)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8633)
    with ThreadingHTTPServer(("127.0.0.1", parser.parse_args().port), Viewer) as app:
        print(f"http://127.0.0.1:{app.server_port}/", flush=True)
        try:
            app.serve_forever()
        except KeyboardInterrupt:
            pass
