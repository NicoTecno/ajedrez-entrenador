"""Detección y validación de jugadas dentro de texto libre (libros, notas, transcripciones).

Idea central: una secuencia de jugadas sólo se da por *verificada* si se puede reproducir entera desde una
posición conocida (la inicial, un FEN dado, o la continuación de una línea ya verificada). Si es ilegal desde
una posición conocida, el fragmento es sospechoso (OCR, errata, fuente rara) y va a cuarentena. Si no hay
dónde anclarla (p. ej. "tras 12...Cf6 13.Ag5"), queda como *sin anclar*: se conserva pero marcada.
"""
from __future__ import annotations

import io
import logging
import re
from dataclasses import dataclass, field
from functools import lru_cache

import chess
import chess.pgn

# Letra de pieza en cada notación -> letra inglesa.
PIECES: dict[str, dict[str, str]] = {
    "en": {"K": "K", "Q": "Q", "R": "R", "B": "B", "N": "N"},
    "es": {"R": "K", "D": "Q", "T": "R", "A": "B", "C": "N"},
    "de": {"K": "K", "D": "Q", "T": "R", "L": "B", "S": "N"},
    "fr": {"R": "K", "D": "Q", "T": "R", "F": "B", "C": "N"},
}
DIALECTS = tuple(PIECES)

FIGURINES = {
    "♔": "K", "♕": "Q", "♖": "R", "♗": "B", "♘": "N",
    "♚": "K", "♛": "Q", "♜": "R", "♝": "B", "♞": "N",
}
PAWN_FIGURINES = "♙♟"

MAX_POSITIONS = 400

# python-chess escribe cada jugada ilegal en el log; nosotros las capturamos en `game.errors`.
logging.getLogger("chess.pgn").setLevel(logging.CRITICAL)


def clean_text(text: str) -> str:
    """Normaliza caracteres que rompen la lectura de jugadas (guiones, ×, espacios raros, ligaduras)."""
    t = text.replace("\u00a0", " ").replace("\u200b", "").replace("\u00ad", "")
    t = t.replace("–", "-").replace("—", "-").replace("−", "-").replace("‑", "-")
    t = t.replace("×", "x").replace("ﬁ", "fi").replace("ﬂ", "fl")
    t = t.replace("½-½", "1/2-1/2")
    return t


def apply_figurines(text: str, dialect: str) -> str:
    """Convierte figuras unicode (♘f3) en la letra de pieza de la notación elegida."""
    native = {en: nat for nat, en in PIECES[dialect].items()}
    for pawn in PAWN_FIGURINES:
        text = text.replace(pawn, "")
    for fig, en in FIGURINES.items():
        text = text.replace(fig, native[en])
    return text


@lru_cache(maxsize=None)
def _patterns(dialect: str) -> tuple[re.Pattern[str], dict[str, str]]:
    P = "".join(PIECES[dialect])
    sq = "[a-h][1-8]"
    san = (
        r"(?:[0O]-[0O]-[0O]|[0O]-[0O]"
        rf"|[{P}]?{sq}[-x:]{sq}(?:=?[{P}])?"
        rf"|[{P}](?:{sq}|[a-h]|[1-8])?[x:]?{sq}"
        rf"|[a-h][x:][a-h][1-8](?:=?[{P}])?"
        rf"|{sq}(?:=?[{P}])?)"
        r"[+#]?(?:[!?]{1,2})?(?:e\.p\.)?"
    )
    master = re.compile(
        r"(?P<comment>\{[^}]*\})"
        r"|(?P<result>(?<![0-9/])(?:1-0|0-1|1/2-1/2)(?![0-9])|\*)"
        r"|(?P<num>\d{1,3}\s?(?P<dots>\.\.\.|…|\.)(?!(?![0O]-[0O])[0-9]))"
        r"|(?P<nag>\$\d+)"
        rf"|(?P<san>(?<![A-Za-z0-9]){san}(?![A-Za-z0-9]))"
        r"|(?P<open>\()|(?P<close>\))"
        r"|(?P<punct>[,;:.])"
        r"|(?P<word>[^\s(),;:.{}]+)"
    )
    return master, PIECES[dialect]


@dataclass
class Token:
    kind: str
    text: str
    start: int
    end: int
    num: int = 0
    dots: int = 0


def tokenize(text: str, dialect: str) -> list[Token]:
    master, _ = _patterns(dialect)
    out: list[Token] = []
    for m in master.finditer(text):
        kind = m.lastgroup or "word"
        if kind == "dots":  # lastgroup puede ser el subgrupo
            kind = "num"
        tok = Token(kind, m.group(0), m.start(), m.end())
        if kind == "num":
            digits = re.match(r"\d+", tok.text)
            tok.num = int(digits.group(0)) if digits else 0
            tok.dots = 1 if m.group("dots") == "." else 3
        out.append(tok)
    return out


def normalize_san(tok: str, dialect: str) -> str:
    """Token escrito en la notación `dialect` -> SAN inglés que entiende python-chess."""
    to_en = PIECES[dialect]
    t = re.sub(r"[!?]+$", "", tok.replace("e.p.", "")).replace(":", "x")
    if re.match(r"^[0O]-[0O]", t):  # enroque con ceros o con letra O
        return t.replace("0", "O")
    if t[0] in to_en:  # pieza inicial: Cf3 -> Nf3
        t = to_en[t[0]] + t[1:]
    letters = "".join(k for k in to_en if to_en[k] != "K")
    m = re.match(rf"^(.*[a-h][18])=?([{letters}])([+#]?)$", t)  # promoción: e8D / e8=D -> e8=Q
    if m:
        t = f"{m.group(1)}={to_en[m.group(2)]}{m.group(3)}"
    return t


@dataclass
class Run:
    start: int
    end: int
    first_num: int
    first_dots: int
    tokens: list[Token]
    moves: int

    def pgn_text(self, dialect: str) -> str:
        parts: list[str] = []
        for t in self.tokens:
            if t.kind == "san":
                parts.append(normalize_san(t.text, dialect))
            elif t.kind == "num":
                parts.append(f"{t.num}{'.' if t.dots == 1 else '...'}")
            elif t.kind in ("open", "close", "nag", "result"):
                parts.append(t.text)
        return " ".join(parts)


def extract_runs(text: str, dialect: str) -> list[Run]:
    """Secuencias de jugadas numeradas ("1.e4 e5 2.Nf3 (2.f4) 2...Nc6"). Un WORD cualquiera las corta."""
    toks = tokenize(text, dialect)
    runs: list[Run] = []
    cur: list[Token] = []
    depth = 0
    moves = 0

    def flush() -> None:
        nonlocal cur, depth, moves
        if cur and moves > 0:
            first = next(t for t in cur if t.kind == "num")
            body = list(cur)
            for _ in range(depth):  # paréntesis sin cerrar: se cierran
                body.append(Token("close", ")", body[-1].end, body[-1].end))
            runs.append(Run(cur[0].start, cur[-1].end, first.num, first.dots, body, moves))
        cur, depth, moves = [], 0, 0

    for t in toks:
        if t.kind == "num":
            cur.append(t)
        elif t.kind == "san":
            if cur:
                cur.append(t)
                moves += 1
        elif t.kind in ("nag", "punct"):
            if cur:
                cur.append(t)
        elif t.kind == "comment":
            continue
        elif t.kind == "result":
            if cur:
                cur.append(t)
                flush()
        elif t.kind == "open":
            if cur:
                depth += 1
                cur.append(t)
        elif t.kind == "close":
            if cur and depth > 0:
                depth -= 1
                cur.append(t)
            else:
                flush()
        else:  # word
            flush()
    flush()
    return runs


def extract_unnumbered(text: str, dialect: str, min_moves: int = 3) -> list[list[str]]:
    """Jugadas sueltas consecutivas sin número (transcripciones habladas). Devuelve listas de SAN inglés."""
    out: list[list[str]] = []
    cur: list[str] = []
    for t in tokenize(text, dialect):
        if t.kind == "san":
            cur.append(normalize_san(t.text, dialect))
        elif t.kind in ("punct", "nag"):
            continue
        else:
            if len(cur) >= min_moves:
                out.append(cur)
            cur = []
    if len(cur) >= min_moves:
        out.append(cur)
    return out


# ---------------------------------------------------------------- validación

_ILLEGAL = re.compile(r"(illegal|invalid|ambiguous) san: '([^']+)' in (.+?)(?: while parsing|$)")


def _clean_error(err: object) -> str:
    s = str(err)
    m = _ILLEGAL.search(s)
    if not m:
        return s[:200]
    kind = {"illegal": "ilegal", "invalid": "inválida", "ambiguous": "ambigua"}[m.group(1)]
    return f"Jugada {kind} '{m.group(2)}' en la posición {m.group(3)}"


def epd_of(board: chess.Board) -> str:
    """Misma clave que `epd()` del núcleo TS: FEN sin contadores (y en passant sólo si es capturable)."""
    return " ".join(board.fen().split(" ")[:4])


def collect_positions(game: chess.pgn.Game) -> tuple[list[tuple[str, bool]], int, chess.Board]:
    """EPD de todas las posiciones (línea principal y variantes), nº de semijugadas y tablero final principal."""
    seen: dict[str, bool] = {}
    plies = 0

    def walk(node: chess.pgn.GameNode, main: bool) -> None:
        nonlocal plies
        for i, child in enumerate(node.variations):
            is_main = main and i == 0
            plies += 1
            if len(seen) < MAX_POSITIONS:
                seen.setdefault(epd_of(child.board()), False)
            walk(child, is_main)

    walk(game, True)
    main_end = game.end().board()
    seen[epd_of(main_end)] = True  # la posición final de la línea principal es "de lo que se habla"
    items = list(seen.items())
    return items, plies, main_end


@dataclass
class ChessInfo:
    state: str = "none"  # none | verified | partial | unanchored | invalid
    runs: int = 0
    plies: int = 0
    positions: list[tuple[str, bool]] = field(default_factory=list)
    reasons: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return self.state != "invalid"


def replay(movetext: str, fen: str | None = None) -> tuple[chess.pgn.Game | None, list[str]]:
    header = f'[SetUp "1"]\n[FEN "{fen}"]\n\n' if fen else ""
    game = chess.pgn.read_game(io.StringIO(header + movetext))
    if game is None:
        return None, ["No se pudo leer la línea"]
    return game, [_clean_error(e) for e in game.errors]


class Analyzer:
    """Analiza fragmentos de un mismo documento en orden; recuerda dónde terminó la última línea verificada."""

    def __init__(self, dialect: str = "en", speech: bool = False):
        if dialect not in PIECES:
            raise ValueError(f"Notación desconocida: {dialect}")
        self.dialect = dialect
        self.speech = speech
        self._cont: chess.Board | None = None

    def analyze(self, text: str) -> ChessInfo:
        text = apply_figurines(clean_text(text), self.dialect)
        info = ChessInfo()
        verified = unanchored = 0
        seen: dict[str, bool] = {}

        def add(positions: list[tuple[str, bool]]) -> None:
            for e, end in positions:
                if len(seen) < MAX_POSITIONS:
                    seen[e] = seen.get(e, False) or end

        for run in extract_runs(text, self.dialect):
            info.runs += 1
            body = run.pgn_text(self.dialect)
            start_board: chess.Board | None = None
            anchor = ""
            if run.first_num == 1 and run.first_dots == 1:
                start_board, anchor = chess.Board(), "inicio"
            elif self._cont is not None and run.first_num == self._cont.fullmove_number and (
                (run.first_dots == 1) == (self._cont.turn == chess.WHITE)
            ):
                start_board, anchor = self._cont.copy(), "continuación"

            if start_board is None:
                unanchored += 1
                continue
            game, errors = replay(body, None if start_board.fen() == chess.STARTING_FEN else start_board.fen())
            if game is not None and not errors:
                positions, plies, end_board = collect_positions(game)
                add(positions)
                info.plies += plies
                verified += 1
                self._cont = end_board
            elif anchor == "inicio":
                info.reasons.extend(errors or ["Línea ilegal desde la posición inicial"])
            else:  # intentó continuar una línea previa y no cuadra: puede ser otra rama; sin anclar
                unanchored += 1

        if self.speech:
            for sans in extract_unnumbered(text, self.dialect):
                info.runs += 1
                b = chess.Board()
                ok = True
                for s in sans:
                    try:
                        b.push_san(s)
                    except ValueError:
                        ok = False
                        break
                if ok:
                    g = chess.pgn.Game()
                    n = g
                    b2 = chess.Board()
                    for s in sans:
                        n = n.add_variation(b2.push_san(s))
                    positions, plies, end_board = collect_positions(g)
                    add(positions)
                    info.plies += plies
                    verified += 1
                    self._cont = end_board
                else:
                    unanchored += 1  # lo hablado no se puede descartar: puede empezar a mitad de partida

        info.positions = list(seen.items())
        if info.reasons:
            info.state = "invalid"
        elif info.runs == 0:
            info.state = "none"
        elif verified and not unanchored:
            info.state = "verified"
        elif verified:
            info.state = "partial"
        else:
            info.state = "unanchored"
        return info


def score_dialect(texts: list[str], dialect: str) -> int:
    """Qué tan bien explica una notación el texto: jugadas legales y jugadas reconocidas, menos errores.

    Una notación equivocada no reconoce las letras de las piezas ("Cf3" no es jugada en inglés), así que corta
    las líneas pronto; la correcta las lee enteras. Los errores pesan poco para que una errata del libro no
    decida por sí sola.
    """
    score = 0
    for text in texts:
        text = apply_figurines(clean_text(text), dialect)
        for run in extract_runs(text, dialect):
            score += run.moves  # jugadas que esta notación sabe leer
            if run.first_num == 1 and run.first_dots == 1:
                game, errors = replay(run.pgn_text(dialect))
                if game is not None:
                    _, plies, _ = collect_positions(game)
                    score += 2 * plies - len(errors)
    return score


def detect_dialect(texts: list[str]) -> tuple[str, dict[str, int]]:
    scores = {d: score_dialect(texts, d) for d in DIALECTS}
    best = max(DIALECTS, key=lambda d: (scores[d], d == "en"))
    return (best if scores[best] > 0 else "en"), scores
