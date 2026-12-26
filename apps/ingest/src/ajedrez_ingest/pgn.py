"""PGN: se valida cada partida con python-chess; las comentadas se indexan por posición."""
from __future__ import annotations

import io
import re
from dataclasses import dataclass, field
from typing import Iterator

import chess
import chess.pgn

from .chesstext import _clean_error, epd_of

_GAME_SPLIT = re.compile(r"\n\s*\n(?=\[(?:Event|White|Site|Date)\s)")
_COMMAND = re.compile(r"\[%[^\]]*\]")


@dataclass
class Piece:
    kind: str  # game | comment
    text: str
    loc: str
    positions: list[tuple[str, bool]] = field(default_factory=list)
    chess: str = "verified"
    reasons: list[str] = field(default_factory=list)
    raw: str | None = None


def split_games(text: str) -> list[str]:
    text = text.replace("\r\n", "\n").lstrip("\ufeff")
    return [g.strip() for g in _GAME_SPLIT.split(text) if g.strip()]


def _text(node: chess.pgn.GameNode, plural: str, singular: str) -> str:
    """Comentarios de un nodo; python-chess 2.x los guarda en listas (`comments`), 1.x en un texto (`comment`)."""
    v = getattr(node, plural, None)
    if v is None:
        v = getattr(node, singular, "")
    return " ".join(v) if isinstance(v, (list, tuple)) else (v or "")


def _clean_comment(c: str) -> str:
    return re.sub(r"\s+", " ", _COMMAND.sub("", c)).strip()


def _summary(h: chess.pgn.Headers) -> str:
    who = f"{h.get('White', '?')} – {h.get('Black', '?')}"
    extra = [h.get(k, "") for k in ("Event", "Date", "Result")]
    extra = [e for e in extra if e and e not in ("?", "????.??.??", "*")]
    eco = h.get("Opening") or h.get("ECO", "")
    head = who + (f" ({', '.join(extra)})" if extra else "")
    return head + (f" · {eco}" if eco and eco != "?" else "")


def _label(board: chess.Board, move: chess.Move, first: bool) -> str:
    san = board.san(move)
    n = board.fullmove_number
    if board.turn == chess.WHITE:
        return f"{n}.{san}"
    return f"{n}...{san}" if first else san


def _walk(node: chess.pgn.GameNode, board: chess.Board, path: list[str]) -> Iterator[tuple[str, chess.Board]]:
    """Comentarios de cada nodo: (texto con su jugada de contexto, tablero tras la jugada)."""
    for i, child in enumerate(node.variations):
        label = _label(board, child.move, first=(not path) or i > 0)
        b2 = board.copy(stack=False)
        b2.push(child.move)
        here = path + [label]
        comment = _clean_comment(_text(child, "starting_comments", "starting_comment") + " " + _text(child, "comments", "comment"))
        if comment:
            ctx = " ".join(here[-5:])
            yield f"Tras {ctx}: {comment}", b2
        yield from _walk(child, b2, here if i == 0 else [label])


def game_pieces(game_text: str) -> list[Piece]:
    game = chess.pgn.read_game(io.StringIO(game_text))
    if game is None or (not game.variations and not _text(game, "comments", "comment")):
        return []
    head = _summary(game.headers)
    if game.errors:
        return [Piece("game", f"{head}\n{game_text}"[:4000], "partida", chess="invalid",
                      reasons=[_clean_error(e) for e in game.errors], raw=game_text)]
    exporter = chess.pgn.StringExporter(headers=False, variations=True, comments=True, columns=None)
    moves = _COMMAND.sub("", game.accept(exporter)).strip()
    comments = list(_walk(game, game.board(), []))
    intro = _clean_comment(_text(game, "comments", "comment"))
    pieces: list[Piece] = []
    if comments:
        pieces.append(Piece("game", f"{head}" + (f"\n{intro}" if intro else ""), "partida"))
        for text, board in comments:
            if len(text) < 30:
                continue
            pieces.append(Piece("comment", f"{head}\n{text}", "partida", [(epd_of(board), True)]))
    else:
        pieces.append(Piece("game", f"{head}\n{intro}\n{moves}".replace("\n\n", "\n"), "partida"))
    return pieces
