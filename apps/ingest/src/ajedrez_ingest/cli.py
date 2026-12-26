from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import db
from .config import kb_path
from .embeddings import DEFAULT_MODEL, OllamaEmbedder, VectorIndex, embed_missing
from .pipeline import KIND_BY_SUFFIX, fix_chunk, ingest_file
from .search import search


def _files(paths: list[str]) -> list[Path]:
    out: list[Path] = []
    for raw in paths:
        p = Path(raw)
        if p.is_dir():
            out += sorted(f for f in p.rglob("*") if f.suffix.lower() in KIND_BY_SUFFIX)
        else:
            out.append(p)
    return out


def cmd_add(a: argparse.Namespace) -> int:
    con = db.connect()
    files = _files(a.paths)
    if not files:
        print("No encontré archivos soportados.")
        return 1
    if a.title and len(files) > 1:
        print("--title sólo sirve con un archivo.")
        return 2
    bad = 0
    for f in files:
        try:
            r = ingest_file(con, f, title=a.title, kind=a.kind, lang=a.lang, notation=a.notation, force=a.force)
        except (ValueError, FileNotFoundError) as e:
            print(f"✗ {f.name}: {e}")
            bad += 1
            continue
        if r.skipped:
            print(f"· {f.name}: ya estaba (id {r.source_id})")
            continue
        print(f"✓ {r.title}  [{r.kind}, notación {r.notation}, id {r.source_id}]")
        print(f"    {r.chunks} fragmentos · {r.verified} con jugadas verificadas · {r.unanchored} sin anclar · "
              f"{r.quarantined} en cuarentena · {r.positions} posiciones indexadas")
        for w in r.warnings:
            print(f"    ! {w}")
        if r.quarantined:
            print("    → revisá con: ajedrez-ingest quarantine list")
    return 1 if bad else 0


def cmd_list(a: argparse.Namespace) -> int:
    con = db.connect()
    rows = con.execute(
        """SELECT s.id, s.title, s.kind, s.notation, COUNT(c.id) n, SUM(c.status='quarantined') q
           FROM sources s LEFT JOIN chunks c ON c.source_id = s.id GROUP BY s.id ORDER BY s.added_at""").fetchall()
    if not rows:
        print("La base está vacía. Probá: ajedrez-ingest add <archivo>")
    for r in rows:
        print(f"{r['id']}  {r['kind']:<5} {r['n']:>5} frag.  {r['q'] or 0:>3} en cuarentena  {r['title']}")
    return 0


def cmd_remove(a: argparse.Namespace) -> int:
    con = db.connect()
    row = con.execute("SELECT title FROM sources WHERE id = ?", (a.id,)).fetchone()
    if not row:
        print("No existe esa fuente.")
        return 1
    db.delete_source(con, a.id)
    print(f"Eliminada: {row['title']}")
    return 0


def cmd_search(a: argparse.Namespace) -> int:
    con = db.connect()
    emb = OllamaEmbedder(a.model)
    vectors = VectorIndex.load(con, a.model) if not a.no_vectors else None
    hits = search(con, a.query or "", fen=a.fen, k=a.k, embedder=emb if vectors else None, vectors=vectors)
    if a.json:
        print(json.dumps([h.to_json() for h in hits], ensure_ascii=False, indent=2))
        return 0
    if not hits:
        print("Sin resultados.")
    for i, h in enumerate(hits, 1):
        flag = {"verified": "✔ jugadas verificadas", "partial": "◐ parcial", "unanchored": "? jugadas sin anclar"}.get(h.chess, "")
        print(f"[{i}] {h.source} · {h.loc} · {', '.join(h.via)} {('· ' + flag) if flag else ''}  (id {h.id})")
        print("    " + h.text[:400].replace("\n", " ") + ("…" if len(h.text) > 400 else ""))
    return 0


def cmd_embed(a: argparse.Namespace) -> int:
    con = db.connect()
    emb = OllamaEmbedder(a.model)
    if not emb.available():
        print(f"El modelo '{a.model}' no está disponible en Ollama. Instalalo con:  ollama pull {a.model}")
        return 1
    n = embed_missing(con, emb, progress=lambda d, t: print(f"\r  {d}/{t}", end="", flush=True))
    print(f"\nListo: {n} fragmentos con embedding.")
    return 0


def cmd_quarantine(a: argparse.Namespace) -> int:
    con = db.connect()
    if a.qcmd == "list":
        rows = con.execute(
            """SELECT c.id, c.loc, c.reasons, s.title FROM chunks c JOIN sources s ON s.id = c.source_id
               WHERE c.status = 'quarantined' ORDER BY s.title, c.ordinal""").fetchall()
        if not rows:
            print("Nada en cuarentena.")
        for r in rows:
            reasons = json.loads(r["reasons"])
            print(f"#{r['id']}  {r['title']} · {r['loc']}\n    {reasons[0] if reasons else ''}")
        return 0
    row = con.execute("SELECT c.*, s.title FROM chunks c JOIN sources s ON s.id = c.source_id WHERE c.id = ?", (a.id,)).fetchone()
    if row is None:
        print("No existe ese fragmento.")
        return 1
    if a.qcmd == "show":
        print(f"#{row['id']}  {row['title']} · {row['loc']}  [{row['status']}]")
        for r in json.loads(row["reasons"]):
            print(f"  ✗ {r}")
        print("\n" + (row["raw"] or row["text"]))
    elif a.qcmd == "accept":
        db.set_status(con, a.id, "accepted")
        print("Aceptado tal cual: entra a la búsqueda (sin posiciones indexadas).")
    elif a.qcmd == "drop":
        db.unindex_chunk(con, a.id)
        con.execute("DELETE FROM chunks WHERE id = ?", (a.id,))
        con.commit()
        print("Descartado.")
    elif a.qcmd == "fix":
        text = Path(a.file).read_text(encoding="utf-8") if a.file else a.text
        info = fix_chunk(con, a.id, text)
        if info.state == "invalid":
            print("Sigue habiendo jugadas inválidas:")
            for r in info.reasons:
                print(f"  ✗ {r}")
            return 1
        print(f"Corregido y validado ({info.state}, {len(info.positions)} posiciones).")
    return 0


def cmd_transcribe(a: argparse.Namespace) -> int:
    from .config import data_dir
    from .transcribe import MEDIA_SUFFIXES, TranscribeUnavailable, Transcriber, transcribe_to_srt

    files: list[Path] = []
    for raw in a.paths:
        p = Path(raw)
        files += sorted(f for f in p.rglob("*") if f.suffix.lower() in MEDIA_SUFFIXES) if p.is_dir() else [p]
    files = [f for f in files if f.is_file()]
    if not files:
        print("No encontré archivos de audio/video.")
        return 1
    if a.title and len(files) > 1:
        print("--title sólo sirve con un archivo.")
        return 2
    try:
        tr = Transcriber(a.model, a.device, a.language)
    except TranscribeUnavailable as e:
        print(e)
        return 1
    out_dir = Path(a.out) if a.out else data_dir() / "transcripts"
    con = None if a.no_ingest else db.connect()
    bad = 0
    for f in files:
        print(f"♪ {f.name}")
        try:
            srt, fresh = transcribe_to_srt(tr, f, out_dir, force=a.force)
        except Exception as e:  # noqa: BLE001  (un archivo dañado no debe frenar el resto)
            print(f"    ✗ {e}")
            bad += 1
            continue
        if not fresh:
            print(f"    ya transcripto: {srt.name} (--force para rehacer)")
        if con is not None:
            r = ingest_file(con, srt, title=a.title or f.stem, kind="video", lang=a.language, notation="es", force=a.force)
            if r.skipped:
                print("    ya estaba en la base")
            else:
                print(f"    → {r.chunks} fragmentos · {r.verified} con jugadas verificadas · {r.unanchored} sin anclar · {r.positions} posiciones")
    return 1 if bad else 0


def cmd_serve(a: argparse.Namespace) -> int:
    from .server import serve

    serve(a.port, model=a.model)
    return 0


def cmd_stats(a: argparse.Namespace) -> int:
    con = db.connect()
    c = lambda sql: con.execute(sql).fetchone()[0]  # noqa: E731
    print(f"Base: {kb_path()}")
    quarantined = c("SELECT COUNT(*) FROM chunks WHERE status = 'quarantined'")
    print(f"  fuentes {c('SELECT COUNT(*) FROM sources')} · fragmentos {c('SELECT COUNT(*) FROM chunks')} (en cuarentena {quarantined})")
    print(f"  posiciones indexadas {c('SELECT COUNT(*) FROM positions')} · embeddings {c('SELECT COUNT(*) FROM embeddings')}")
    return 0


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(prog="ajedrez-ingest", description="Ingesta de libros, PGN y transcripciones.")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("add", help="Ingerir archivos o carpetas (pdf, epub, pgn, srt, vtt, txt, md)")
    s.add_argument("paths", nargs="+")
    s.add_argument("--title")
    s.add_argument("--kind", choices=["book", "pgn", "video", "note"])
    s.add_argument("--lang", default="es")
    s.add_argument("--notation", default="auto", choices=["auto", "en", "es", "de", "fr"],
                   help="letras de las piezas (auto: la detecta probando cuál da jugadas legales)")
    s.add_argument("--force", action="store_true", help="reprocesar aunque ya esté")
    s.set_defaults(fn=cmd_add)

    s = sub.add_parser("transcribe", help="Transcribir audio/video con Whisper y agregarlo a la base")
    s.add_argument("paths", nargs="+")
    s.add_argument("--model", default="large-v3-turbo", help="tiny, base, small, medium, large-v3, large-v3-turbo…")
    s.add_argument("--language", default="es")
    s.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    s.add_argument("--title")
    s.add_argument("--out", help="carpeta de los .srt (por defecto data/transcripts)")
    s.add_argument("--no-ingest", action="store_true", help="sólo generar el .srt")
    s.add_argument("--force", action="store_true", help="rehacer aunque ya exista")
    s.set_defaults(fn=cmd_transcribe)

    sub.add_parser("list", help="Fuentes cargadas").set_defaults(fn=cmd_list)
    sub.add_parser("stats", help="Resumen de la base").set_defaults(fn=cmd_stats)
    s = sub.add_parser("remove", help="Quitar una fuente")
    s.add_argument("id")
    s.set_defaults(fn=cmd_remove)

    s = sub.add_parser("search", help="Buscar en la base")
    s.add_argument("query", nargs="?")
    s.add_argument("--fen", help="traer lo que se dice de esta posición exacta")
    s.add_argument("-k", type=int, default=6)
    s.add_argument("--json", action="store_true")
    s.add_argument("--no-vectors", action="store_true")
    s.add_argument("--model", default=DEFAULT_MODEL)
    s.set_defaults(fn=cmd_search)

    s = sub.add_parser("embed", help="Calcular embeddings con Ollama (opcional)")
    s.add_argument("--model", default=DEFAULT_MODEL)
    s.set_defaults(fn=cmd_embed)

    s = sub.add_parser("serve", help="API local para la app web")
    s.add_argument("--port", type=int, default=8765)
    s.add_argument("--model", default=DEFAULT_MODEL)
    s.set_defaults(fn=cmd_serve)

    q = sub.add_parser("quarantine", help="Revisar fragmentos con jugadas inválidas")
    qs = q.add_subparsers(dest="qcmd", required=True)
    qs.add_parser("list")
    for name in ("show", "accept", "drop"):
        x = qs.add_parser(name)
        x.add_argument("id", type=int)
    x = qs.add_parser("fix", help="Reemplazar el texto y revalidar")
    x.add_argument("id", type=int)
    g = x.add_mutually_exclusive_group(required=True)
    g.add_argument("--text")
    g.add_argument("--file")
    q.set_defaults(fn=cmd_quarantine)

    args = p.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    raise SystemExit(main())
