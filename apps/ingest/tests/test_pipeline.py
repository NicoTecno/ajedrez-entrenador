import json
import zipfile

import pymupdf
import pytest

from ajedrez_ingest import db
from ajedrez_ingest.chesstext import epd_of
from ajedrez_ingest.embeddings import VectorIndex, embed_missing
from ajedrez_ingest.pgn import game_pieces, split_games
from ajedrez_ingest.pipeline import fix_chunk, ingest_file
from ajedrez_ingest.readers.subtitles import parse_cues, read_subtitles
from ajedrez_ingest.search import fts_query, search
import chess

LIBRO_ES = """# Capítulo 1: La Española

La Ruy López nace tras 1.e4 e5 2.Cf3 Cc6 3.Ab5, una jugada que presiona al defensor del peón de e5.

Las negras suelen responder 3...a6 4.Aa4 Cf6 5.0-0 Ae7 con un juego sólido y flexible.

## Una trampa

Cuidado con la errata: 1.e4 e5 2.Cf3 Cc6 3.Ab5 a6 4.Ac6 dxc6 5.Cxe5 gana un peón. Pero 1.e4 e5 2.Cf6 es ilegal.
"""

PGN = '''[Event "Estudio de la Italiana"]
[White "Estudio"]
[Black "Línea"]
[Result "*"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 {La Italiana: el alfil apunta a f7 y prepara el desarrollo rápido.} Bc5 4. c3 {Se prepara d4 para ocupar el centro con tempo.} Nf6 *

[Event "Partida corrupta"]
[White "A"]
[Black "B"]
[Result "*"]

1. e4 e5 2. Ke4 Nc6 *

[Event "Sin comentarios"]
[White "X"]
[Black "Y"]
[Result "1-0"]

1. d4 d5 2. c4 e6 1-0
'''


def test_split_games_y_cuarentena_de_pgn():
    games = split_games(PGN)
    assert len(games) == 3
    a, b, c = (game_pieces(g) for g in games)
    assert [p.kind for p in a] == ["game", "comment", "comment"]
    assert all(p.chess == "verified" for p in a)
    # la posición indexada de un comentario es la posición tras la jugada comentada
    bd = chess.Board()
    for m in "e4 e5 Nf3 Nc6 Bc4".split():
        bd.push_san(m)
    assert a[1].positions == [(epd_of(bd), True)]
    assert b[0].chess == "invalid" and "Ke4" in b[0].reasons[0]
    assert [p.kind for p in c] == ["game"] and "d4" in c[0].text


def test_ingesta_de_libro_en_espanol(con, tmp_path):
    f = tmp_path / "ruy.md"
    f.write_text(LIBRO_ES, encoding="utf-8")
    r = ingest_file(con, f, title="Ruy López", kind="book")
    assert r.notation == "es" and r.chunks >= 1
    assert r.quarantined == 1  # la errata
    q = con.execute("SELECT id, reasons FROM chunks WHERE status='quarantined'").fetchone()
    assert "Cf6" in q["reasons"] or "Nf6" in q["reasons"]
    # lo bueno se busca; lo cuarentenado no
    hits = search(con, "Ruy López alfil presiona")
    assert hits and all(h.chess != "invalid" for h in hits)
    assert not search(con, "errata ilegal")


def test_mismo_archivo_no_se_duplica_y_force_reprocesa(con, tmp_path):
    f = tmp_path / "a.txt"
    f.write_text("1.e4 e5 2.Nf3 Nc6 es la apertura abierta más clásica.", encoding="utf-8")
    assert not ingest_file(con, f).skipped
    assert ingest_file(con, f).skipped
    r = ingest_file(con, f, force=True)
    assert not r.skipped
    assert con.execute("SELECT COUNT(*) FROM sources").fetchone()[0] == 1
    assert con.execute("SELECT COUNT(*) FROM chunks_fts").fetchone()[0] == con.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]


def test_formato_no_soportado(con, tmp_path):
    f = tmp_path / "x.docx"
    f.write_bytes(b"x")
    with pytest.raises(ValueError):
        ingest_file(con, f)


def test_circuito_de_cuarentena(con, tmp_path):
    f = tmp_path / "n.txt"
    f.write_text("La línea 1.e4 e5 2.Nf6 gana material según el autor.", encoding="utf-8")
    ingest_file(con, f, notation="en")
    cid = con.execute("SELECT id FROM chunks WHERE status='quarantined'").fetchone()["id"]
    assert not search(con, "gana material")
    # corregir mal: sigue en cuarentena
    assert fix_chunk(con, cid, "La línea 1.e4 e5 2.Nf6 gana material").state == "invalid"
    assert not search(con, "gana material")
    # corregir bien: valida, indexa y agrega posiciones
    info = fix_chunk(con, cid, "La línea 1.e4 e5 2.Nf3 gana tiempo según el autor.")
    assert info.state == "verified"
    h = search(con, "gana tiempo")
    assert h and h[0].chess == "verified"
    fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2"
    assert search(con, fen=fen)[0].id == cid and search(con, fen=fen)[0].via == ["posición"]
    # y aceptar tal cual también es posible
    cid2 = con.execute("INSERT INTO chunks(source_id, ordinal, kind, text, status, chess) SELECT id, 99, 'prose', 'texto raro aceptable', 'quarantined', 'invalid' FROM sources").lastrowid
    db.set_status(con, cid2, "accepted")
    assert search(con, "aceptable")


def test_busqueda_por_posicion_prioriza_el_final_de_la_linea(con, tmp_path):
    f = tmp_path / "e.pgn"
    f.write_text(PGN, encoding="utf-8")
    r = ingest_file(con, f)
    assert r.quarantined == 1
    b = chess.Board()
    for m in "e4 e5 Nf3 Nc6 Bc4".split():
        b.push_san(m)
    hits = search(con, fen=b.fen())
    assert len(hits) == 1 and "alfil apunta a f7" in hits[0].text
    assert "partida corrupta" not in " ".join(h.text.lower() for h in search(con, "corrupta"))


def test_fts_query_sanea():
    assert fts_query('alfil "OR" (e4) NEAR* ') == '"alfil" OR "OR" OR "e4" OR "NEAR"'
    assert fts_query("?! -") is None


def test_epub(con, tmp_path):
    p = tmp_path / "libro.epub"
    with zipfile.ZipFile(p, "w") as z:
        z.writestr("META-INF/container.xml", '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>')
        z.writestr("OEBPS/content.opf", '<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Mi libro</dc:title></metadata><manifest><item id="c1" href="c1.xhtml"/><item id="c2" href="c2.xhtml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>')
        z.writestr("OEBPS/c1.xhtml", "<html><head><title>x</title></head><body><h1>Apertura</h1><p>Tras 1.d4 d5 2.c4 e6 las negras aceptan el gambito rechazado.</p></body></html>")
        z.writestr("OEBPS/c2.xhtml", "<html><body><h2>Final</h2><p>El rey activo vale como una pieza extra&nbsp;en el final.</p></body></html>")
    r = ingest_file(con, p, notation="en")
    assert r.title == "Mi libro" and r.chunks == 2 and r.verified == 1
    h = search(con, "gambito rechazado")
    assert h[0].loc == "Apertura"
    assert search(con, "rey activo")[0].loc == "Final"


def test_pdf_con_texto_y_pdf_escaneado(con, tmp_path):
    doc = pymupdf.open()
    for i in range(4):
        pg = doc.new_page()
        pg.insert_text((72, 60), "Encabezado repetido del libro", fontsize=9)
        pg.insert_text((72, 120), f"Página {i}: tras 1.e4 e5 2.Nf3 Nc6 3.Bb5 la Española domina el centro.", fontsize=11)
        pg.insert_text((72, 780), str(i + 1), fontsize=9)
    p = tmp_path / "t.pdf"
    doc.save(p)
    r = ingest_file(con, p, notation="en")
    assert r.verified >= 1 and not r.warnings
    texts = " ".join(row["text"] for row in con.execute("SELECT text FROM chunks"))
    assert "Encabezado repetido" not in texts  # encabezado corrido eliminado
    blank = pymupdf.open()
    for _ in range(3):
        blank.new_page()
    p2 = tmp_path / "scan.pdf"
    blank.save(p2)
    r2 = ingest_file(con, p2)
    assert any("OCR" in w for w in r2.warnings)


SRT = """1
00:00:01,000 --> 00:00:04,000
Hoy vemos la apertura italiana.

2
00:00:04,000 --> 00:00:09,000
peón e cuatro, peón e cinco, caballo f tres, caballo c seis

3
00:00:09,000 --> 00:00:12,000
alfil c cuatro y las blancas apuntan a f7.

4
00:01:30,000 --> 00:01:35,000
Segunda parte del video.
"""


def test_subtitulos_y_video(con, tmp_path):
    cues = parse_cues(SRT)
    assert len(cues) == 4 and cues[1][0] == 4.0
    f = tmp_path / "italiana.srt"
    f.write_text(SRT, encoding="utf-8")
    blocks = read_subtitles(f)
    assert [b.loc for b in blocks] == ["00:01–00:12", "01:30–01:35"]
    r = ingest_file(con, f, title="Italiana (video)")
    assert r.kind == "video" and r.verified == 1
    h = search(con, "alfil apuntan f7")
    assert h[0].loc.startswith("00:01") and h[0].chess == "verified"


def test_subtitulos_de_youtube_con_lineas_repetidas(tmp_path):
    vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nhola a todos\n\n00:00:03.000 --> 00:00:05.000\nhola a todos\nhoy el gambito\n\n00:00:05.000 --> 00:00:07.000\nhoy el gambito<00:00:06.000><c> de dama</c>\n"
    f = tmp_path / "y.vtt"
    f.write_text(vtt, encoding="utf-8")
    text = " ".join(b.text for b in read_subtitles(f))
    assert text.count("hola a todos") == 1 and "gambito de dama" in text


class FakeEmbedder:
    model = "fake"

    def embed(self, texts):
        vocab = ["alfil", "torre", "rey", "peón", "final", "apertura"]
        return [[float(t.lower().count(w)) + 0.01 for w in vocab] for t in texts]


def test_embeddings_y_busqueda_hibrida(con, tmp_path):
    f = tmp_path / "v.txt"
    f.write_text("El alfil y el alfil dominan.\n\nLa torre en el final es clave.\n\nEl rey en el final.", encoding="utf-8")
    ingest_file(con, f)
    n = embed_missing(con, FakeEmbedder(), batch=2)
    assert n == con.execute("SELECT COUNT(*) FROM chunks").fetchone()[0] and n >= 1
    assert embed_missing(con, FakeEmbedder()) == 0  # idempotente
    idx = VectorIndex.load(con, "fake")
    hits = search(con, "torre", embedder=FakeEmbedder(), vectors=idx)
    assert hits and "vector" in hits[0].via


def test_api_sin_http(tmp_path):
    from ajedrez_ingest.server import Api

    kb = tmp_path / "kb.sqlite"
    c = db.connect(kb)
    f = tmp_path / "n.txt"
    f.write_text("1.e4 e5 2.Nf3 Nc6 3.Bb5 es la Ruy López.", encoding="utf-8")
    ingest_file(c, f, notation="en")
    c.close()
    api = Api(kb, use_embeddings=False)
    assert api.health()["chunks"] == 1
    assert api.sources()[0]["quarantined"] == 0
    assert api.search("Ruy", None, 5, None, None)[0]["chess"] == "verified"
    fen = "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"
    assert api.search("", fen, 5, None, None)[0]["via"] == ["posición"]
