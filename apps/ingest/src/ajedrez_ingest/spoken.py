"""Pasa jugadas dichas en voz alta ("caballo f tres", "enroque corto") a notación escrita.

Whisper suele transcribir las jugadas como texto ("Cf3", "caballo f3") o como palabras ("caballo efe tres");
esto cubre las segundas para que `chesstext` las pueda leer. Sólo español por ahora.
"""
from __future__ import annotations

import re
import unicodedata

PIECE_WORDS = {"rey": "R", "dama": "D", "reina": "D", "torre": "T", "alfil": "A", "caballo": "C", "peon": ""}
CAPTURE_WORDS = {"toma", "captura", "come", "por", "x"}
FILES = {
    "a": "a", "b": "b", "be": "b", "c": "c", "ce": "c", "d": "d", "de": "d", "e": "e",
    "f": "f", "efe": "f", "g": "g", "ge": "g", "h": "h", "hache": "h",
}
# Nombres que también son palabras comunes ("a", "de", "e", "se"): sólo se aceptan con contexto.
AMBIGUOUS_FILES = {"a", "de", "e", "c", "b", "d"}
RANKS = {"uno": "1", "dos": "2", "tres": "3", "cuatro": "4", "cinco": "5", "seis": "6", "siete": "7", "ocho": "8",
         "1": "1", "2": "2", "3": "3", "4": "4", "5": "5", "6": "6", "7": "7", "8": "8"}


def _fold(w: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", w.lower()) if unicodedata.category(c) != "Mn")


def spoken_to_san(text: str) -> str:
    """Reemplaza las jugadas habladas por su notación en español (R, D, T, A, C). El resto queda igual."""
    words = re.findall(r"\S+", text)
    out: list[str] = []
    i = 0
    prev_was_move = False
    while i < len(words):
        w = _fold(words[i]).strip(".,;:!?¡¿")
        # enroque
        if w == "enroque" and i + 1 < len(words):
            nxt = _fold(words[i + 1]).strip(".,;:!?")
            if nxt in ("corto", "largo"):
                out.append("O-O" if nxt == "corto" else "O-O-O")
                i += 2
                prev_was_move = True
                continue
        j = i
        piece = ""
        has_piece = False
        if w in PIECE_WORDS:
            piece, has_piece = PIECE_WORDS[w], True
            j += 1
        cap = False
        if j < len(words) and _fold(words[j]).strip(".,;:") in CAPTURE_WORDS:
            cap = True
            j += 1
        if has_piece or cap:  # "caballo f3", "alfil toma e5": la casilla ya viene escrita
            sq = re.fullmatch(r"([a-h][1-8])[.,;:!?]*", _fold(words[j])) if j < len(words) else None
            if sq:
                out.append(f"{piece}{'x' if cap else ''}{sq.group(1)}")
                i = j + 1
                prev_was_move = True
                continue
        if j + 1 < len(words):
            f = _fold(words[j]).strip(".,;:")
            r = _fold(words[j + 1]).strip(".,;:!?")
            if f in FILES and r in RANKS:
                context = has_piece or cap or prev_was_move
                if f not in AMBIGUOUS_FILES or context:
                    out.append(f"{piece}{'x' if cap else ''}{FILES[f]}{RANKS[r]}")
                    i = j + 2
                    prev_was_move = True
                    continue
        out.append(words[i])
        prev_was_move = False
        i += 1
    return " ".join(out)
