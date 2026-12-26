"""Descarga los sets de piezas abiertos de Lichess (lila/public/piece) para generar datos de entrenamiento.
Uso: python tools/fetch_pieces.py   → data/pieces/<set>/<wP|bK|...>.svg  y data/pieces/COPYING.md
"""
from __future__ import annotations

import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

RAW = "https://raw.githubusercontent.com/lichess-org/lila/master/public/piece"
API = "https://api.github.com/repos/lichess-org/lila/contents/public/piece"
OUT = Path(__file__).resolve().parent.parent / "data" / "pieces"
NAMES = [f"{c}{p}" for c in "wb" for p in "PNBRQK"]


def get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "ajedrez-scanner"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def fetch(job: tuple[str, str]) -> tuple[str, str, bool]:
    s, n = job
    dest = OUT / s / f"{n}.svg"
    if dest.exists() and dest.stat().st_size > 0:
        return s, n, True
    try:
        data = get(f"{RAW}/{s}/{n}.svg")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        return s, n, True
    except Exception:  # noqa: BLE001
        return s, n, False


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    sets = [d["name"] for d in json.loads(get(API)) if d["type"] == "dir"]
    try:
        (OUT / "COPYING.md").write_bytes(get(f"{RAW}/COPYING.md"))
    except Exception:  # noqa: BLE001
        pass
    with ThreadPoolExecutor(8) as ex:
        res = list(ex.map(fetch, [(s, n) for s in sets for n in NAMES]))
    ok: dict[str, int] = {}
    for s, _, good in res:
        ok[s] = ok.get(s, 0) + good
    full = sorted(s for s, c in ok.items() if c == 12)
    bad = sorted(s for s, c in ok.items() if c != 12)
    print(f"{len(full)} sets completos: {' '.join(full)}")
    if bad:
        print(f"incompletos/omitidos: {' '.join(f'{s}({ok[s]})' for s in bad)}")


if __name__ == "__main__":
    main()
