from __future__ import annotations

import re

from .readers import Block

TARGET = 1200
MAX = 2000

# Corta frases sin romper "12. Nf3": no corta tras un dígito.
_SENTENCE = re.compile(r"(?<=[.!?])(?<![0-9])\s+(?=[A-ZÁÉÍÓÚÑ¿¡])")


def _split_long(text: str) -> list[str]:
    if len(text) <= MAX:
        return [text]
    parts, cur = [], ""
    for sent in _SENTENCE.split(text):
        if cur and len(cur) + len(sent) + 1 > TARGET:
            parts.append(cur)
            cur = sent
        else:
            cur = f"{cur} {sent}".strip()
    if cur:
        parts.append(cur)
    out: list[str] = []
    for p in parts:  # frases gigantes sin puntuación: corte duro por palabras
        while len(p) > MAX:
            cut = p.rfind(" ", 0, TARGET) or TARGET
            out.append(p[:cut])
            p = p[cut:].strip()
        out.append(p)
    return out


def _merge_loc(first: str, last: str) -> str:
    if first == last or not last:
        return first
    a, b = re.fullmatch(r"p\. (\d+)", first), re.fullmatch(r"p\. (\d+)", last)
    if a and b:
        return f"p. {a.group(1)}–{b.group(1)}"
    return first


def chunk_blocks(blocks: list[Block]) -> list[tuple[str, str]]:
    """Junta párrafos contiguos del mismo grupo hasta ~TARGET caracteres. Devuelve (texto, ubicación)."""
    out: list[tuple[str, str]] = []
    cur: list[str] = []
    first_loc = last_loc = ""
    group = None
    size = 0

    def flush() -> None:
        nonlocal cur, size
        if cur:
            out.append(("\n\n".join(cur), _merge_loc(first_loc, last_loc)))
        cur, size = [], 0

    for b in blocks:
        for piece in _split_long(b.text):
            if group is not None and (b.group != group or (size and size + len(piece) > TARGET)):
                flush()
            if not cur:
                first_loc = b.loc
            cur.append(piece)
            last_loc = b.loc
            group = b.group
            size += len(piece)
    flush()
    return out
