from __future__ import annotations

import re
from pathlib import Path

from . import Block


def read_text_file(path: Path) -> list[Block]:
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "utf-16", "cp1252", "latin-1"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeError:
            continue
    return blocks_from_text(text)


def blocks_from_text(text: str) -> list[Block]:
    """Párrafos separados por línea en blanco; los encabezados Markdown (#) marcan la ubicación."""
    blocks: list[Block] = []
    heading = ""
    for para in re.split(r"\n\s*\n", text.replace("\r\n", "\n")):
        para = para.strip()
        if not para:
            continue
        m = re.match(r"^#{1,6}\s+(.+)$", para)
        if m and "\n" not in para:
            heading = m.group(1).strip()
            continue
        blocks.append(Block(re.sub(r"\s*\n\s*", " ", para), heading, heading))
    return blocks
