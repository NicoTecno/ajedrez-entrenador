"""Embeddings opcionales vía Ollama. La búsqueda funciona sin ellos (BM25); con ellos mejora lo semántico."""
from __future__ import annotations

import json
import sqlite3
import urllib.error
import urllib.request
from typing import Callable, Protocol

import numpy as np

DEFAULT_MODEL = "bge-m3"  # multilingüe (es/en), 1024 dim
DEFAULT_HOST = "http://127.0.0.1:11434"


class Embedder(Protocol):
    model: str

    def embed(self, texts: list[str]) -> list[list[float]]: ...


class OllamaEmbedder:
    def __init__(self, model: str = DEFAULT_MODEL, host: str = DEFAULT_HOST, timeout: float = 120):
        self.model, self.host, self.timeout = model, host.rstrip("/"), timeout

    def _post(self, path: str, body: dict) -> dict:
        req = urllib.request.Request(self.host + path, json.dumps(body).encode(), {"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            return json.loads(r.read())

    def available(self) -> bool:
        try:
            with urllib.request.urlopen(self.host + "/api/tags", timeout=3) as r:
                names = [m["name"] for m in json.loads(r.read()).get("models", [])]
            return any(n == self.model or n.startswith(self.model + ":") for n in names)
        except (urllib.error.URLError, OSError, ValueError):
            return False

    def embed(self, texts: list[str]) -> list[list[float]]:
        return self._post("/api/embed", {"model": self.model, "input": texts})["embeddings"]


def _unit(v: list[float]) -> np.ndarray:
    a = np.asarray(v, dtype=np.float32)
    n = float(np.linalg.norm(a))
    return a / n if n else a


def embed_missing(con: sqlite3.Connection, embedder: Embedder, batch: int = 16,
                  progress: Callable[[int, int], None] | None = None) -> int:
    rows = con.execute(
        """SELECT c.id, c.text FROM chunks c
           WHERE c.status IN ('ok','accepted')
             AND NOT EXISTS (SELECT 1 FROM embeddings e WHERE e.chunk_id = c.id AND e.model = ?)
           ORDER BY c.id""",
        (embedder.model,),
    ).fetchall()
    done = 0
    for i in range(0, len(rows), batch):
        part = rows[i : i + batch]
        vecs = embedder.embed([r["text"][:6000] for r in part])
        for r, v in zip(part, vecs):
            u = _unit(v)
            con.execute("INSERT OR REPLACE INTO embeddings(chunk_id, model, dim, vec) VALUES (?,?,?,?)",
                        (r["id"], embedder.model, len(u), u.tobytes()))
        con.commit()
        done += len(part)
        if progress:
            progress(done, len(rows))
    return done


class VectorIndex:
    def __init__(self, ids: np.ndarray, mat: np.ndarray):
        self.ids, self.mat = ids, mat

    @classmethod
    def load(cls, con: sqlite3.Connection, model: str) -> "VectorIndex | None":
        rows = con.execute(
            """SELECT e.chunk_id, e.dim, e.vec FROM embeddings e JOIN chunks c ON c.id = e.chunk_id
               WHERE e.model = ? AND c.status IN ('ok','accepted')""", (model,)).fetchall()
        if not rows:
            return None
        ids = np.array([r["chunk_id"] for r in rows], dtype=np.int64)
        mat = np.stack([np.frombuffer(r["vec"], dtype=np.float32) for r in rows])
        return cls(ids, mat)

    def top(self, query_vec: list[float], k: int) -> list[tuple[int, float]]:
        q = _unit(query_vec)
        sims = self.mat @ q
        idx = np.argsort(-sims)[:k]
        return [(int(self.ids[i]), float(sims[i])) for i in idx]
