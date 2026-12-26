"""API local de sólo lectura para que la app web consulte la base (Coach IA, fase 6)."""
from __future__ import annotations

import json
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import db
from .embeddings import DEFAULT_MODEL, OllamaEmbedder, VectorIndex
from .search import search

ALLOWED_ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173", "http://127.0.0.1:4173"}


class Api:
    """Lógica de la API sin HTTP (para probarla directo)."""

    def __init__(self, kb: Path | str | None = None, model: str = DEFAULT_MODEL, use_embeddings: bool = True):
        self.kb, self.model = kb, model
        self.embedder = OllamaEmbedder(model) if use_embeddings else None
        self._vec: tuple[int, VectorIndex | None] | None = None

    def _con(self) -> sqlite3.Connection:
        return db.connect(self.kb)

    def _vectors(self, con: sqlite3.Connection) -> VectorIndex | None:
        n = con.execute("SELECT COUNT(*) FROM embeddings WHERE model = ?", (self.model,)).fetchone()[0]
        if self._vec is None or self._vec[0] != n:
            self._vec = (n, VectorIndex.load(con, self.model) if n else None)
        return self._vec[1]

    def health(self) -> dict:
        con = self._con()
        try:
            c = lambda sql: con.execute(sql).fetchone()[0]  # noqa: E731
            return {
                "ok": True,
                "sources": c("SELECT COUNT(*) FROM sources"),
                "chunks": c("SELECT COUNT(*) FROM chunks WHERE status IN ('ok','accepted')"),
                "quarantined": c("SELECT COUNT(*) FROM chunks WHERE status = 'quarantined'"),
                "embeddings": c("SELECT COUNT(*) FROM embeddings"),
                "embedding_model": self.model if self.embedder else None,
            }
        finally:
            con.close()

    def sources(self) -> list[dict]:
        con = self._con()
        try:
            rows = con.execute(
                """SELECT s.id, s.title, s.kind, s.lang, s.notation, s.added_at,
                          SUM(c.status IN ('ok','accepted')) AS chunks, SUM(c.status = 'quarantined') AS quarantined
                   FROM sources s LEFT JOIN chunks c ON c.source_id = s.id GROUP BY s.id ORDER BY s.added_at""").fetchall()
            return [{**dict(r), "chunks": r["chunks"] or 0, "quarantined": r["quarantined"] or 0} for r in rows]
        finally:
            con.close()

    def search(self, q: str, fen: str | None, k: int, source: list[str] | None, kinds: list[str] | None) -> list[dict]:
        con = self._con()
        try:
            hits = search(con, q, fen=fen, k=max(1, min(k, 30)), embedder=self.embedder,
                          vectors=self._vectors(con) if self.embedder else None, source_ids=source, kinds=kinds)
            return [h.to_json() for h in hits]
        finally:
            con.close()


def make_handler(api: Api):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):  # silencioso
            pass

        def _send(self, code: int, body: object) -> None:
            data = json.dumps(body, ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            origin = self.headers.get("Origin")
            if origin in ALLOWED_ORIGINS:
                self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_OPTIONS(self):
            self._send(204, {})

        def do_GET(self):
            u = urlparse(self.path)
            qs = parse_qs(u.query)
            first = lambda k, d=None: qs.get(k, [d])[0]  # noqa: E731
            try:
                if u.path == "/api/health":
                    self._send(200, api.health())
                elif u.path == "/api/sources":
                    self._send(200, api.sources())
                elif u.path == "/api/search":
                    q, fen = first("q", ""), first("fen")
                    if not q and not fen:
                        self._send(400, {"error": "Falta q o fen"})
                        return
                    self._send(200, api.search(q, fen, int(first("k", "8")), qs.get("source"), qs.get("kind")))
                else:
                    self._send(404, {"error": "No existe"})
            except Exception as e:  # noqa: BLE001
                self._send(500, {"error": str(e)})

    return Handler


def serve(port: int = 8765, kb: Path | str | None = None, model: str = DEFAULT_MODEL) -> None:
    api = Api(kb, model)
    httpd = ThreadingHTTPServer(("127.0.0.1", port), make_handler(api))  # sólo local
    print(f"API de conocimiento en http://127.0.0.1:{port}  (Ctrl+C para salir)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
