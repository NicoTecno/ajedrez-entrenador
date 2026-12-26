from __future__ import annotations

import sqlite3
from pathlib import Path

from .config import kb_path

SCHEMA = """
CREATE TABLE IF NOT EXISTS sources(
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,            -- book | pgn | video | note
  path TEXT,
  lang TEXT,
  notation TEXT,
  sha256 TEXT NOT NULL UNIQUE,
  added_at TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS chunks(
  id INTEGER PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  kind TEXT NOT NULL,            -- prose | speech | game | comment
  text TEXT NOT NULL,
  loc TEXT NOT NULL DEFAULT '',
  chess TEXT NOT NULL DEFAULT 'none',   -- none | verified | partial | unanchored | invalid
  status TEXT NOT NULL DEFAULT 'ok',    -- ok | quarantined | accepted
  reasons TEXT NOT NULL DEFAULT '[]',
  raw TEXT
);
CREATE INDEX IF NOT EXISTS chunks_source ON chunks(source_id, ordinal);
CREATE INDEX IF NOT EXISTS chunks_status ON chunks(status);
CREATE TABLE IF NOT EXISTS positions(
  epd TEXT NOT NULL,
  chunk_id INTEGER NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
  is_end INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS positions_epd ON positions(epd);
CREATE INDEX IF NOT EXISTS positions_chunk ON positions(chunk_id);
CREATE TABLE IF NOT EXISTS embeddings(
  chunk_id INTEGER PRIMARY KEY REFERENCES chunks(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  dim INTEGER NOT NULL,
  vec BLOB NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, tokenize='unicode61 remove_diacritics 2');
"""

SEARCHABLE = ("ok", "accepted")


def connect(path: Path | str | None = None) -> sqlite3.Connection:
    p = Path(path) if path else kb_path()
    if str(p) != ":memory:":
        p.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(p))
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    con.executescript(SCHEMA)
    return con


def index_chunk(con: sqlite3.Connection, chunk_id: int, text: str) -> None:
    con.execute("INSERT INTO chunks_fts(rowid, text) VALUES (?, ?)", (chunk_id, text))


def unindex_chunk(con: sqlite3.Connection, chunk_id: int) -> None:
    con.execute("DELETE FROM chunks_fts WHERE rowid = ?", (chunk_id,))


def delete_source(con: sqlite3.Connection, source_id: str) -> None:
    ids = [r[0] for r in con.execute("SELECT id FROM chunks WHERE source_id = ?", (source_id,))]
    for cid in ids:
        unindex_chunk(con, cid)
    con.execute("DELETE FROM sources WHERE id = ?", (source_id,))
    con.commit()


def set_status(con: sqlite3.Connection, chunk_id: int, status: str) -> None:
    row = con.execute("SELECT text, status FROM chunks WHERE id = ?", (chunk_id,)).fetchone()
    if row is None:
        raise KeyError(chunk_id)
    was = row["status"] in SEARCHABLE
    now = status in SEARCHABLE
    con.execute("UPDATE chunks SET status = ? WHERE id = ?", (status, chunk_id))
    if now and not was:
        index_chunk(con, chunk_id, row["text"])
    elif was and not now:
        unindex_chunk(con, chunk_id)
    con.commit()
