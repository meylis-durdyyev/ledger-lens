"""Serve the local dashboard. Start it with python3 serve.py."""
import argparse
import csv
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from ledger import connect, data, ingest, overlap_export, seed

ROOT = Path(__file__).resolve().parent
ASSETS = {"/": ("index.html", "text/html"), "/style.css": ("style.css", "text/css"),
          "/app.js": ("app.js", "text/javascript"), "/demo.json": ("demo.json", "application/json") }


class Handler(BaseHTTPRequestHandler):
    def send_body(self, body, content_type, status=200):
        self.send_response(status)
        self.send_header("Content-Type", content_type + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def json(self, payload, status=200):
        self.send_body(json.dumps(payload).encode(), "application/json", status)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ASSETS:
            name, mime = ASSETS[path]
            self.send_body((ROOT / name).read_bytes(), mime)
        elif path == "/api/ledger":
            db = connect(self.server.database)
            try:
                self.json(data(db))
            finally:
                db.close()
        elif path == "/sample.csv":
            self.send_body(overlap_export().encode(), "text/csv")
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path != "/api/import":
            self.send_error(404)
            return
        if self.headers.get_content_type() != "application/json":
            self.json({"error": "Use a JSON import request."}, 415)
            return
        db = None
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 2_000_000:
                raise ValueError("Choose a CSV smaller than 2 MB.")
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict) or not isinstance(payload.get("csv"), str):
                raise ValueError("The import must contain CSV text.")
            source = str(payload.get("name") or "import.csv")[:150]
            db = connect(self.server.database)
            self.json(ingest(db, source, payload["csv"]))
        except (ValueError, csv.Error) as exc:
            self.json({"error": str(exc)}, 400)
        finally:
            if db is not None:
                db.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--database", type=Path, default=ROOT / "ledger.sqlite3")
    args = parser.parse_args()
    db = connect(args.database)
    seed(db)
    db.close()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.database = args.database
        print(f"Ledger Lens is running at http://127.0.0.1:{args.port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
