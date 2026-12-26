from __future__ import annotations

import re
import sqlite3
from dataclasses import asdict, dataclass, field

from .embeddings import Embedder, VectorIndex

RRF_K = 60
WEIGHTS = {"texto": 1.0, "vector": 1.0, "posición": 1.5}


@dataclass
class Hit:
    id: int
    source_id: str
    source: str
    kind: str
    loc: str
    text: str
    chess: str
    score: float = 0.0
    via: list[str] = field(default_factory=list)

    def to_json(self) -> dict:
        return asdict(self)


def fts_query(q: str) -> str | None:
    toks = [t for t in re.findall(r"\w+", q, re.UNICODE) if len(t) > 1 or t.isdigit()]
    return " OR ".join(f'"{t}"' for t in toks[:24]) or None


def _epd(fen: str) -> str:
    return " ".join(fen.split()[:4])


def search(con: sqlite3.Connection, q: str = "", *, fen: str | None = None, k: int = 8,
           embedder: Embedder | None = None, vectors: VectorIndex | None = None,
           source_ids: list[str] | None = None, kinds: list[str] | None = None) -> list[Hit]:
    lists: dict[str, list[int]] = {}
    fq = fts_query(q) if q else None
    if fq:
        rows = con.execute("SELECT rowid FROM chunks_fts WHERE chunks_fts MATCH ? ORDER BY rank LIMIT 60", (fq,)).fetchall()
        lists["texto"] = [r[0] for r in rows]
    if q and embedder is not None and vectors is not None:
        try:
            qv = embedder.embed([q])[0]
            lists["vector"] = [cid for cid, _ in vectors.top(qv, 60)]
        except Exception:  # Ollama caído: la búsqueda sigue con lo demás
            pass
    if fen:
        rows = con.execute(
            """SELECT chunk_id FROM positions WHERE epd = ? GROUP BY chunk_id ORDER BY MAX(is_end) DESC, chunk_id LIMIT 30""",
            (_epd(fen),)).fetchall()
        lists["posición"] = [r[0] for r in rows]

    scores: dict[int, float] = {}
    via: dict[int, list[str]] = {}
    for name, ids in lists.items():
        for rank, cid in enumerate(ids):
            scores[cid] = scores.get(cid, 0.0) + WEIGHTS[name] / (RRF_K + rank + 1)
            via.setdefault(cid, []).append(name)
    if not scores:
        return []

    ids = sorted(scores, key=lambda c: -scores[c])
    marks = ",".join("?" * len(ids))
    rows = con.execute(
        f"""SELECT c.id, c.source_id, s.title, c.kind, c.loc, c.text, c.chess
            FROM chunks c JOIN sources s ON s.id = c.source_id
            WHERE c.id IN ({marks}) AND c.status IN ('ok','accepted')""", ids).fetchall()
    by_id = {r["id"]: r for r in rows}
    hits: list[Hit] = []
    for cid in ids:
        r = by_id.get(cid)
        if r is None or (source_ids and r["source_id"] not in source_ids) or (kinds and r["kind"] not in kinds):
            continue
        hits.append(Hit(cid, r["source_id"], r["title"], r["kind"], r["loc"], r["text"], r["chess"], round(scores[cid], 5), via[cid]))
        if len(hits) >= k:
            break
    return hits
