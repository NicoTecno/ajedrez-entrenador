from __future__ import annotations

import hashlib
import json
import sqlite3
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from . import db
from .chesstext import Analyzer, ChessInfo, detect_dialect
from .chunking import chunk_blocks
from .pgn import game_pieces, split_games
from .readers import Block
from .readers.epub import read_epub
from .readers.pdf import read_pdf
from .readers.subtitles import read_subtitles
from .readers.text import read_text_file
from .spoken import spoken_to_san
from .transcribe import MEDIA_SUFFIXES

KIND_BY_SUFFIX = {".pgn": "pgn", ".epub": "book", ".pdf": "book", ".srt": "video", ".vtt": "video", ".txt": "note", ".md": "note"}


@dataclass
class Report:
    path: str
    title: str = ""
    source_id: str = ""
    kind: str = ""
    notation: str = ""
    chunks: int = 0
    verified: int = 0
    unanchored: int = 0
    quarantined: int = 0
    positions: int = 0
    skipped: bool = False
    warnings: list[str] = field(default_factory=list)


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def _insert_chunk(con: sqlite3.Connection, source_id: str, ordinal: int, kind: str, text: str, loc: str,
                  chess_state: str, reasons: list[str], positions: list[tuple[str, bool]], raw: str | None = None) -> str:
    status = "quarantined" if chess_state == "invalid" else "ok"
    cur = con.execute(
        "INSERT INTO chunks(source_id, ordinal, kind, text, loc, chess, status, reasons, raw) VALUES (?,?,?,?,?,?,?,?,?)",
        (source_id, ordinal, kind, text, loc, chess_state, status, json.dumps(reasons, ensure_ascii=False), raw),
    )
    cid = cur.lastrowid
    assert cid is not None
    if status == "ok":
        db.index_chunk(con, cid, text)
        con.executemany("INSERT INTO positions(epd, chunk_id, is_end) VALUES (?,?,?)", [(e, cid, int(end)) for e, end in positions])
    return status


def _ingest_prose(con: sqlite3.Connection, source_id: str, blocks: list[Block], kind: str, notation: str, rep: Report) -> None:
    speech = kind == "video"
    chunks = chunk_blocks(blocks)
    if notation == "auto":
        sample = [t for t, _ in chunks[:300]]
        notation, scores = detect_dialect([spoken_to_san(t) if speech else t for t in sample])
        ranked = sorted(scores.values(), reverse=True)
        if ranked[0] == 0:
            rep.warnings.append("No encontré jugadas numeradas para detectar la notación; uso inglesa (--notation para cambiarla).")
        else:
            rep.warnings.append(f"Notación detectada: {notation} (puntajes {scores})")
            if ranked[0] - ranked[1] < max(3, ranked[0] // 5):
                rep.warnings.append("La detección no es concluyente: si las piezas se leen mal, repetí con --notation es|en|de|fr.")
    rep.notation = notation
    an = Analyzer(notation, speech=speech)
    for i, (text, loc) in enumerate(chunks):
        info: ChessInfo = an.analyze(spoken_to_san(text) if speech else text)
        st = _insert_chunk(con, source_id, i, "speech" if speech else "prose", text, loc, info.state, info.reasons, info.positions,
                           raw=text if info.state == "invalid" else None)
        rep.chunks += 1
        rep.positions += len(info.positions) if st == "ok" else 0
        if st == "quarantined":
            rep.quarantined += 1
        elif info.state in ("verified", "partial"):
            rep.verified += 1
        elif info.state == "unanchored":
            rep.unanchored += 1


def _ingest_pgn(con: sqlite3.Connection, source_id: str, path: Path, rep: Report) -> None:
    text = read_text_file_raw(path)
    n = 0
    for game in split_games(text):
        for piece in game_pieces(game):
            st = _insert_chunk(con, source_id, n, piece.kind, piece.text, piece.loc, piece.chess, piece.reasons,
                               piece.positions, raw=piece.raw)
            n += 1
            rep.chunks += 1
            if st == "quarantined":
                rep.quarantined += 1
            else:
                rep.verified += 1
                rep.positions += len(piece.positions)
    rep.notation = "en"


def read_text_file_raw(path: Path) -> str:
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def ingest_file(con: sqlite3.Connection, path: Path | str, *, title: str | None = None, kind: str | None = None,
                lang: str = "es", notation: str = "auto", force: bool = False) -> Report:
    p = Path(path)
    rep = Report(path=str(p))
    if not p.is_file():
        raise FileNotFoundError(p)
    suffix = p.suffix.lower()
    if suffix in MEDIA_SUFFIXES:
        raise ValueError("Es audio/video: transcribilo primero con  ajedrez-ingest transcribe <archivo>")
    if suffix not in KIND_BY_SUFFIX:
        raise ValueError(f"Formato no soportado: {suffix} (soportados: {', '.join(sorted(KIND_BY_SUFFIX))})")
    kind = kind or KIND_BY_SUFFIX[suffix]
    sha = file_sha256(p)
    source_id = sha[:12]
    existing = con.execute("SELECT id, title FROM sources WHERE sha256 = ?", (sha,)).fetchone()
    if existing and not force:
        rep.skipped, rep.source_id, rep.title = True, existing["id"], existing["title"]
        rep.warnings.append("Ya estaba ingerido (mismo contenido). Usá --force para reprocesar.")
        return rep
    if existing:
        db.delete_source(con, existing["id"])

    meta: dict = {}
    blocks: list[Block] = []
    if suffix == ".pdf":
        blocks, meta = read_pdf(p)
        if meta.get("scanned_suspect"):
            rep.warnings.append("El PDF casi no tiene texto: probablemente es un escaneo y hace falta OCR (todavía no soportado).")
    elif suffix == ".epub":
        blocks, meta = read_epub(p)
    elif suffix in (".srt", ".vtt"):
        blocks = read_subtitles(p)
    elif suffix in (".txt", ".md"):
        blocks = read_text_file(p)
    if kind == "video" and notation == "auto":
        notation = "es"  # lo hablado en español; Whisper escribe "Cf3" o "caballo f3"
    title = title or meta.get("title") or p.stem
    rep.title, rep.source_id, rep.kind = title, source_id, kind

    con.execute(
        "INSERT INTO sources(id, title, kind, path, lang, notation, sha256, added_at, meta) VALUES (?,?,?,?,?,?,?,?,?)",
        (source_id, title, kind, str(p), lang, notation, sha, datetime.now(timezone.utc).isoformat(timespec="seconds"),
         json.dumps(meta, ensure_ascii=False)),
    )
    try:
        if suffix == ".pgn":
            _ingest_pgn(con, source_id, p, rep)
        else:
            _ingest_prose(con, source_id, blocks, kind, notation, rep)
            if not blocks:
                rep.warnings.append("No se extrajo texto.")
        con.execute("UPDATE sources SET notation = ? WHERE id = ?", (rep.notation, source_id))
        con.commit()
    except Exception:
        con.rollback()
        db.delete_source(con, source_id)
        raise
    return rep


def fix_chunk(con: sqlite3.Connection, chunk_id: int, new_text: str) -> ChessInfo:
    """Reemplaza el texto de un fragmento en cuarentena y lo revalida; si pasa, entra al índice."""
    row = con.execute(
        "SELECT c.id, c.kind, s.notation FROM chunks c JOIN sources s ON s.id = c.source_id WHERE c.id = ?", (chunk_id,)
    ).fetchone()
    if row is None:
        raise KeyError(chunk_id)
    speech = row["kind"] == "speech"
    info = Analyzer(row["notation"] or "en", speech=speech).analyze(spoken_to_san(new_text) if speech else new_text)
    db.unindex_chunk(con, chunk_id)
    con.execute("DELETE FROM positions WHERE chunk_id = ?", (chunk_id,))
    status = "quarantined" if info.state == "invalid" else "ok"
    con.execute("UPDATE chunks SET text = ?, chess = ?, status = ?, reasons = ?, raw = ? WHERE id = ?",
                (new_text, info.state, status, json.dumps(info.reasons, ensure_ascii=False), new_text if status == "quarantined" else None, chunk_id))
    if status == "ok":
        db.index_chunk(con, chunk_id, new_text)
        con.executemany("INSERT INTO positions(epd, chunk_id, is_end) VALUES (?,?,?)", [(e, chunk_id, int(end)) for e, end in info.positions])
    con.execute("DELETE FROM embeddings WHERE chunk_id = ?", (chunk_id,))
    con.commit()
    return info
