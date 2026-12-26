from __future__ import annotations

import posixpath
import re
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree as ET

from . import Block

BLOCK_TAGS = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "tr", "br", "blockquote", "pre", "section", "title"}
HEADINGS = {"h1", "h2", "h3"}
SKIP = {"script", "style", "head"}


class _Extract(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.paras: list[tuple[str, bool]] = []  # (texto, es_encabezado)
        self._buf: list[str] = []
        self._skip = 0
        self._heading = 0

    def _flush(self) -> None:
        t = re.sub(r"\s+", " ", "".join(self._buf)).strip()
        if t:
            self.paras.append((t, self._heading > 0))
        self._buf = []

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if tag in SKIP:
            self._skip += 1
        if tag in BLOCK_TAGS:
            self._flush()
        if tag in HEADINGS:
            self._heading += 1

    def handle_endtag(self, tag: str) -> None:
        if tag in SKIP and self._skip:
            self._skip -= 1
        if tag in BLOCK_TAGS:
            self._flush()
        if tag in HEADINGS and self._heading:
            self._heading -= 1

    def handle_data(self, data: str) -> None:
        if not self._skip:
            self._buf.append(data)

    def close(self) -> None:
        super().close()
        self._flush()


def read_epub(path: Path) -> tuple[list[Block], dict]:
    blocks: list[Block] = []
    meta: dict = {}
    with zipfile.ZipFile(path) as z:
        container = ET.fromstring(z.read("META-INF/container.xml"))
        rootfile = next(e.get("full-path") for e in container.iter() if e.tag.endswith("rootfile"))
        opf = ET.fromstring(z.read(rootfile))
        base = posixpath.dirname(rootfile)
        manifest = {e.get("id"): e.get("href") for e in opf.iter() if e.tag.endswith("}item") or e.tag == "item"}
        for e in opf.iter():
            if e.tag.endswith("}title") and e.text and "title" not in meta:
                meta["title"] = e.text.strip()
        spine = [e.get("idref") for e in opf.iter() if e.tag.endswith("itemref")]
        for idref in spine:
            href = manifest.get(idref)
            if not href:
                continue
            name = posixpath.normpath(posixpath.join(base, href.split("#")[0]))
            try:
                data = z.read(name).decode("utf-8", errors="replace")
            except KeyError:
                continue
            ex = _Extract()
            ex.feed(data)
            ex.close()
            chapter = next((t for t, is_h in ex.paras if is_h), posixpath.basename(name))
            for t, is_h in ex.paras:
                if is_h and t == chapter and not blocks:
                    continue
                blocks.append(Block(t, chapter, name))
    return blocks, meta
