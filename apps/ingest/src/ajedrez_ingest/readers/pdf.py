from __future__ import annotations

import re
from collections import Counter
from pathlib import Path

import pymupdf

from . import Block


def _norm(s: str) -> str:
    return re.sub(r"\d+", "#", re.sub(r"\s+", " ", s)).strip().lower()


def read_pdf(path: Path) -> tuple[list[Block], dict]:
    """Texto por bloques de página. Descarta encabezados/pies repetidos y números de página."""
    doc = pymupdf.open(str(path))
    pages: list[list[tuple[str, bool]]] = []  # (párrafo, está en el margen superior/inferior)
    for page in doc:
        h = page.rect.height
        paras = []
        for b in page.get_text("blocks", sort=True):
            if len(b) > 6 and b[6] != 0:  # 0 = texto, 1 = imagen
                continue
            txt = b[4].strip()
            if txt:
                paras.append((_dehyphenate(txt), b[3] < 0.1 * h or b[1] > 0.9 * h))
        pages.append(paras)
    meta = {"pages": len(pages), **{k: v for k, v in (doc.metadata or {}).items() if v and k in ("title", "author")}}
    doc.close()

    n = max(len(pages), 1)
    seen: Counter[str] = Counter()
    for paras in pages:
        for t in {_norm(p) for p, margin in paras if margin and len(p) < 90}:
            seen[t] += 1
    running = {t for t, c in seen.items() if c >= 3 and c >= 0.3 * n}

    blocks: list[Block] = []
    chars = 0
    for i, paras in enumerate(pages, 1):
        for t, margin in paras:
            if re.fullmatch(r"\s*\d{1,4}\s*", t) or (margin and _norm(t) in running):
                continue
            chars += len(t)
            blocks.append(Block(t, f"p. {i}", f"p{i // 10}"))
    meta["chars"] = chars
    meta["scanned_suspect"] = chars < 60 * n  # una página con texto real tiene cientos de caracteres
    return blocks, meta


def _dehyphenate(text: str) -> str:
    text = re.sub(r"(\w)-\s*\n\s*([a-záéíóúñ])", r"\1\2", text)
    return re.sub(r"\s*\n\s*", " ", text)
