from __future__ import annotations

import re
from pathlib import Path

from . import Block

TIME = re.compile(r"(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})")
WINDOW_SECONDS = 75


def _secs(h: str | None, m: str, s: str, ms: str) -> float:
    return int(h or 0) * 3600 + int(m) * 60 + int(s) + int(ms.ljust(3, "0")[:3]) / 1000


def fmt(t: float) -> str:
    t = int(t)
    return f"{t // 3600}:{t % 3600 // 60:02d}:{t % 60:02d}" if t >= 3600 else f"{t // 60:02d}:{t % 60:02d}"


def parse_cues(text: str) -> list[tuple[float, float, str]]:
    cues: list[tuple[float, float, str]] = []
    lines = text.replace("\r\n", "\n").split("\n")
    i = 0
    while i < len(lines):
        m = TIME.search(lines[i])
        if not m:
            i += 1
            continue
        start = _secs(*m.group(1, 2, 3, 4))
        end = _secs(*m.group(5, 6, 7, 8))
        i += 1
        buf = []
        while i < len(lines) and lines[i].strip():
            buf.append(re.sub(r"<[^>]+>", "", lines[i]).strip())  # etiquetas de estilo/tiempo de VTT
            i += 1
        t = " ".join(x for x in buf if x)
        if t:
            cues.append((start, end, t))
    return cues


def read_subtitles(path: Path) -> list[Block]:
    raw = path.read_bytes()
    text = raw.decode("utf-8-sig", errors="replace")
    cues = parse_cues(text)
    # Las auto-subtítulos de YouTube repiten líneas en cues consecutivas: se descartan duplicados.
    dedup: list[tuple[float, float, str]] = []
    for s, e, t in cues:
        if dedup and (t == dedup[-1][2] or dedup[-1][2].endswith(t)):
            continue
        if dedup and t.startswith(dedup[-1][2]):
            dedup[-1] = (dedup[-1][0], e, t)
            continue
        dedup.append((s, e, t))

    blocks: list[Block] = []
    win_start = 0.0
    buf: list[str] = []
    last_end = 0.0
    for s, e, t in dedup:
        if buf and s - win_start >= WINDOW_SECONDS:
            blocks.append(Block(" ".join(buf), f"{fmt(win_start)}–{fmt(last_end)}", f"t{int(win_start)}"))
            buf, win_start = [], s
        if not buf:
            win_start = s
        buf.append(t)
        last_end = e
    if buf:
        blocks.append(Block(" ".join(buf), f"{fmt(win_start)}–{fmt(last_end)}", f"t{int(win_start)}"))
    return blocks
