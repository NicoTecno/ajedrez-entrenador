"""Generador de tableros sintéticos para entrenar el reconocedor de casillas.

Dibuja posiciones de ajedrez con muchos estilos de piezas y tableros, con los "adornos" típicos de las capturas
(coordenadas, resaltado de última jugada, puntos de jugadas legales, flechas, jaque), y las degrada como una
captura real (reescalado, desenfoque, JPEG, ruido, esquinas mal marcadas). Devuelve las 64 casillas ya recortadas
con el MISMO recorte que usa la app web (margen del 12 % alrededor de cada casilla, 32×32 en gris).
"""
from __future__ import annotations

import colorsys
import io
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

import chess

ROOT = Path(__file__).resolve().parent
PIECES_SVG = ROOT / "data" / "pieces"
PIECES_PNG = ROOT / "data" / "pieces_png"
LABELS = ".PNBRQKpnbrqk"  # índice de clase → pieza FEN ('.' = vacía)
NAMES = {"P": "wP", "N": "wN", "B": "wB", "R": "wR", "Q": "wQ", "K": "wK",
         "p": "bP", "n": "bN", "b": "bB", "r": "bR", "q": "bQ", "k": "bK"}
CROP = 32          # lado de la casilla que entra al modelo
MARGIN = 0.12      # margen alrededor de la casilla, como fracción de su lado (igual en la app web)
RASTER = 192       # resolución a la que se guardan las piezas

# Sets poco realistas para una captura: no se usan ni para entrenar ni para validar.
EXCLUDE = {"disguised", "letter", "shapes", "monarchy", "mono"}


# ----------------------------------------------------------------------------- piezas

def _luminance(img: Image.Image) -> float:
    """Luminancia media de los píxeles opacos de la pieza."""
    a = np.asarray(img.convert("RGBA"), dtype=np.float32)
    m = a[..., 3] > 128
    if not m.any():
        return 0.0
    return float((0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2])[m].mean())


def validate_set(name: str) -> str | None:
    """Devuelve el motivo por el que un set no sirve (rasterizado roto o piezas blancas = negras), o None si está bien."""
    bank = {lab: Image.open(PIECES_PNG / name / f"{n}.png").convert("RGBA") for lab, n in NAMES.items()}
    for lab, im in bank.items():
        cov = float((np.asarray(im)[..., 3] > 40).mean())
        if cov < 0.08:
            return f"pieza {lab} casi vacía ({cov*100:.0f}% de cobertura)"
    diff = np.mean([_luminance(bank[w]) - _luminance(bank[w.lower()]) for w in "PNBRQK"])
    if diff < 35:
        return f"las blancas no se distinguen de las negras (diferencia de luminancia {diff:.0f})"
    return None


def _px_size(path: Path) -> str:
    """Algunos SVG declaran width="50mm": se reemplaza por los píxeles del viewBox para que el rasterizador lo acepte."""
    import re

    txt = path.read_text(encoding="utf-8")
    root = re.search(r"<svg\b[^>]*>", txt)
    vb = re.search(r'viewBox="([-\d.\s,]+)"', root.group(0)) if root else None
    if not root or not vb:
        return txt
    w, h = vb.group(1).replace(",", " ").split()[2:4]
    tag = re.sub(r'\s(width|height)="[^"]*"', "", root.group(0))
    return txt.replace(root.group(0), tag[:-1] + f' width="{w}" height="{h}">', 1)


def rasterize_all() -> list[str]:
    """SVG → PNG con resvg (una sola vez) y validación. Escribe data/pieces_png/_sets.json con los sets buenos."""
    import json

    import resvg_py

    good: list[str] = []
    for d in sorted(PIECES_SVG.iterdir()):
        if not d.is_dir() or d.name in EXCLUDE:
            continue
        try:
            for name in NAMES.values():
                out = PIECES_PNG / d.name / f"{name}.png"
                if not out.exists():
                    out.parent.mkdir(parents=True, exist_ok=True)
                    out.write_bytes(bytes(resvg_py.svg_to_bytes(svg_string=_px_size(d / f"{name}.svg"), width=RASTER, height=RASTER)))
            why = validate_set(d.name)
        except Exception as e:  # noqa: BLE001
            why = f"error al rasterizar: {e}"
        if why:
            print(f"  DESCARTADO {d.name}: {why}")
        else:
            good.append(d.name)
    (PIECES_PNG / "_sets.json").write_text(json.dumps(good))
    return good


def available_sets() -> list[str]:
    import json

    return json.loads((PIECES_PNG / "_sets.json").read_text())


_bank: dict[str, dict[str, Image.Image]] = {}


def piece_set(name: str) -> dict[str, Image.Image]:
    if name not in _bank:
        _bank[name] = {lab: Image.open(PIECES_PNG / name / f"{n}.png").convert("RGBA") for lab, n in NAMES.items()}
    return _bank[name]


# ----------------------------------------------------------------------------- posiciones

def random_position(rng: random.Random) -> list[str]:
    """64 etiquetas (fila 0 = octava fila, de a8 a h1)."""
    mode = rng.random()
    board = chess.Board()
    if mode < 0.6:  # partida al azar
        for _ in range(rng.randint(0, 100)):
            moves = list(board.legal_moves)
            if not moves:
                break
            caps = [m for m in moves if board.is_capture(m)]
            board.push(rng.choice(caps) if caps and rng.random() < 0.3 else rng.choice(moves))
    elif mode < 0.85:  # piezas sueltas con reyes (cubre diagramas de finales y posiciones raras)
        board.clear()
        sqs = rng.sample(range(64), rng.randint(2, 32))
        board.set_piece_at(sqs[0], chess.Piece(chess.KING, True))
        board.set_piece_at(sqs[1], chess.Piece(chess.KING, False))
        for s in sqs[2:]:
            board.set_piece_at(s, chess.Piece(rng.choice([1, 1, 1, 2, 3, 4, 5]), rng.random() < 0.5))
    else:  # posición inicial con bajas
        for s in rng.sample(range(64), rng.randint(0, 14)):
            if board.piece_at(s) and board.piece_at(s).piece_type != chess.KING:
                board.remove_piece_at(s)
    out = ["."] * 64
    for sq in range(64):
        p = board.piece_at(sq)
        if p:
            out[(7 - sq // 8) * 8 + sq % 8] = p.symbol()
    return out


# ----------------------------------------------------------------------------- tema del tablero

PRESETS = [
    ((240, 217, 181), (181, 136, 99)), ((238, 238, 210), (118, 150, 86)), ((222, 227, 230), (140, 162, 173)),
    ((255, 255, 221), (134, 166, 102)), ((235, 236, 208), (115, 149, 82)), ((237, 214, 176), (184, 135, 98)),
    ((234, 233, 210), (75, 115, 153)), ((240, 240, 240), (119, 153, 84)), ((236, 236, 236), (139, 139, 139)),
    ((255, 255, 255), (173, 189, 143)), ((240, 217, 181), (140, 103, 71)), ((222, 184, 135), (139, 90, 43)),
    ((200, 200, 215), (110, 110, 140)), ((245, 245, 245), (120, 120, 120)), ((250, 250, 250), (200, 200, 200)),
]
HIGHLIGHTS = [(155, 199, 0), (246, 246, 105), (255, 255, 51), (20, 85, 30), (255, 170, 0), (130, 151, 105), (100, 150, 255)]


def _hsv(h: float, s: float, v: float) -> tuple[int, int, int]:
    r, g, b = colorsys.hsv_to_rgb(h % 1.0, max(0, min(1, s)), max(0, min(1, v)))
    return int(r * 255), int(g * 255), int(b * 255)


def random_theme(rng: random.Random) -> tuple[tuple[int, int, int], tuple[int, int, int], bool]:
    r = rng.random()
    if r < 0.4:
        light, dark = rng.choice(PRESETS)
        j = lambda c: tuple(max(0, min(255, v + rng.randint(-12, 12))) for v in c)  # noqa: E731
        return j(light), j(dark), False
    if r < 0.6:  # libros: blanco / grises
        l = rng.randint(215, 255)
        d = rng.randint(110, 205)
        return (l, l, l), (d, d, d), True
    h = rng.random()
    return _hsv(h, rng.uniform(0.03, 0.35), rng.uniform(0.82, 1.0)), _hsv(h + rng.uniform(-0.08, 0.08), rng.uniform(0.2, 0.6), rng.uniform(0.38, 0.78)), False


def _smooth_noise(rng: random.Random, size: int, amp: float) -> np.ndarray:
    n = max(2, size // 40)
    a = np.array([[rng.uniform(-1, 1) for _ in range(n)] for _ in range(n)], dtype=np.float32)
    im = Image.fromarray(((a + 1) * 127.5).astype(np.uint8)).resize((size, size), Image.BICUBIC)
    return (np.asarray(im, dtype=np.float32) / 127.5 - 1) * amp


_FONT: dict[int, ImageFont.ImageFont] = {}


def _font(px: int) -> ImageFont.ImageFont:
    px = max(6, px)
    if px not in _FONT:
        for p in ("C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/calibri.ttf"):
            try:
                _FONT[px] = ImageFont.truetype(p, px)
                break
            except OSError:
                continue
        else:
            _FONT[px] = ImageFont.load_default()
    return _FONT[px]


# ----------------------------------------------------------------------------- tablero completo

def render_board(rng: random.Random, labels: list[str], pieces: dict[str, Image.Image], S: int) -> Image.Image:
    """Tablero 8S×8S (RGB) con piezas, tema y adornos."""
    N = 8 * S
    light, dark, grayscale = random_theme(rng)
    yy, xx = np.mgrid[0:8, 0:8]
    pattern = np.kron(((yy + xx) % 2 == 1).astype(np.float32), np.ones((S, S), dtype=np.float32))  # 1 = oscura
    base = np.where(pattern[..., None] > 0, np.array(dark, np.float32), np.array(light, np.float32))
    if rng.random() < 0.4:
        base = base * (1 + _smooth_noise(rng, N, rng.uniform(0.02, 0.1))[..., None])
    if grayscale and rng.random() < 0.3:  # rayado de libro en las casillas oscuras
        step = rng.randint(3, 7)
        ii, jj = np.mgrid[0:N, 0:N]
        hatch = (((ii + jj) % step) == 0) & (pattern > 0)
        base[hatch] *= rng.uniform(0.55, 0.8)
    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB")

    over = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    od = ImageDraw.Draw(over)
    cell = lambda r, c: (c * S, r * S, (c + 1) * S, (r + 1) * S)  # noqa: E731

    # resaltado de última jugada / selección (debajo de las piezas)
    for _ in range(rng.choice([0, 0, 1, 2, 2, 3])):
        r, c = rng.randrange(8), rng.randrange(8)
        col = rng.choice(HIGHLIGHTS)
        od.rectangle(cell(r, c), fill=col + (rng.randint(70, 150),))
    # jaque: degradado rojo radial
    if rng.random() < 0.12:
        ks = [i for i, l in enumerate(labels) if l in "Kk"]
        if ks:
            r, c = divmod(rng.choice(ks), 8)
            grad = Image.radial_gradient("L").resize((S, S))
            red = Image.new("RGBA", (S, S), (230, 30, 30, 0))
            red.putalpha(ImageOps.invert(grad).point(lambda v: int(v * rng.uniform(0.6, 1.0))))
            over.alpha_composite(red, (c * S, r * S))
    img = Image.alpha_composite(img.convert("RGBA"), over)

    # piezas
    for idx, lab in enumerate(labels):
        if lab == ".":
            continue
        r, c = divmod(idx, 8)
        ps = max(4, int(S * rng.uniform(0.84, 1.0)))
        p = pieces[lab].resize((ps, ps), Image.LANCZOS)
        jx = int((S - ps) / 2 + rng.uniform(-0.03, 0.03) * S)
        jy = int((S - ps) / 2 + rng.uniform(-0.03, 0.03) * S)
        img.alpha_composite(p, (c * S + jx, r * S + jy))

    # adornos por encima: puntos de jugadas legales, anillos, flechas, coordenadas
    top = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    td = ImageDraw.Draw(top)
    if rng.random() < 0.3:
        for _ in range(rng.randint(1, 8)):
            i = rng.randrange(64)
            r, c = divmod(i, 8)
            cx, cy = c * S + S / 2, r * S + S / 2
            a = rng.randint(35, 70)
            if labels[i] == ".":
                rad = S * rng.uniform(0.12, 0.18)
                td.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=(20, 20, 20, a))
            else:
                rad = S * 0.47
                td.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), outline=(20, 20, 20, a), width=max(1, int(S * rng.uniform(0.06, 0.1))))
    for _ in range(rng.choice([0, 0, 0, 1, 1, 2])):
        (r1, c1), (r2, c2) = (rng.randrange(8), rng.randrange(8)), (rng.randrange(8), rng.randrange(8))
        if (r1, c1) == (r2, c2):
            continue
        col = rng.choice([(21, 120, 30), (255, 170, 0), (200, 40, 40), (0, 48, 136), (60, 150, 60)]) + (rng.randint(110, 200),)
        x1, y1, x2, y2 = c1 * S + S / 2, r1 * S + S / 2, c2 * S + S / 2, r2 * S + S / 2
        L = math.hypot(x2 - x1, y2 - y1)
        ux, uy = (x2 - x1) / L, (y2 - y1) / L
        w, hl = S * rng.uniform(0.11, 0.17), S * 0.4
        bx, by = x2 - ux * hl, y2 - uy * hl
        td.line((x1, y1, bx, by), fill=col, width=max(1, int(w)))
        px, py = -uy, ux
        td.polygon([(x2, y2), (bx + px * w * 1.1, by + py * w * 1.1), (bx - px * w * 1.1, by - py * w * 1.1)], fill=col)
    if rng.random() < 0.5:  # coordenadas dentro de las casillas
        f = _font(int(S * rng.uniform(0.16, 0.26)))
        for k in range(8):
            for (r, c, t, anchor) in ((7, k, "abcdefgh"[k], "rb"), (k, 0, str(8 - k), "lt")):
                light_sq = (r + c) % 2 == 0
                col = (dark if light_sq else light) + (255,)
                x0, y0, x1, y1 = cell(r, c)
                pos = (x1 - S * 0.06, y1 - S * 0.04) if anchor == "rb" else (x0 + S * 0.06, y0 + S * 0.03)
                td.text(pos, t, font=f, fill=col, anchor="rs" if anchor == "rb" else "la")
    img = Image.alpha_composite(img, top)
    return img.convert("RGB")


# ----------------------------------------------------------------------------- degradación y recorte

def _perspective_coeffs(src: list[tuple[float, float]], dst: list[tuple[float, float]]) -> list[float]:
    A, b = [], []
    for (x, y), (u, v) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); b.append(v)
    return np.linalg.solve(np.array(A, np.float64), np.array(b, np.float64)).tolist()


def degrade(rng: random.Random, board: Image.Image, S: int) -> tuple[Image.Image, int]:
    """Aplica 'captura real': margen, esquinas mal marcadas, reescalado, desenfoque, ruido, JPEG. Devuelve (tablero rectificado, lado de casilla)."""
    N = 8 * S
    pad = int(S * 0.5)
    bg = tuple(rng.randint(0, 255) for _ in range(3)) if rng.random() < 0.6 else tuple(int(v) for v in np.asarray(board)[0, 0])
    canvas = Image.new("RGB", (N + 2 * pad, N + 2 * pad), bg)
    canvas.paste(board, (pad, pad))

    # esquinas del usuario ± error (≤ 0.15 casilla) → se "endereza" con una perspectiva
    e = S * rng.choice([0.03, 0.06, 0.1, 0.15])
    jit = lambda: rng.uniform(-e, e)  # noqa: E731
    corners = [(pad, pad), (pad + N, pad), (pad + N, pad + N), (pad, pad + N)]
    src = [(x + jit(), y + jit()) for x, y in corners]
    # tamaño de salida (resolución final), independiente de la de dibujo
    S2 = max(14, int(S * rng.choice([0.35, 0.5, 0.7, 1.0, 1.0, 1.3, 1.8])))
    N2 = 8 * S2
    coeffs = _perspective_coeffs(src, [(0, 0), (N2, 0), (N2, N2), (0, N2)])
    resample = rng.choice([Image.BILINEAR, Image.BICUBIC, Image.BICUBIC])
    out = canvas.transform((N2, N2), Image.PERSPECTIVE, coeffs, resample)

    if rng.random() < 0.35:
        out = out.filter(ImageFilter.GaussianBlur(rng.uniform(0.3, 1.3)))
    a = np.asarray(out, dtype=np.float32)
    if rng.random() < 0.4:  # brillo / contraste / gamma
        a = (a - 127.5) * rng.uniform(0.6, 1.25) + 127.5 + rng.uniform(-30, 30)
        a = 255 * np.power(np.clip(a, 0, 255) / 255, rng.uniform(0.7, 1.4))
    if rng.random() < 0.3:
        a = a + np.random.default_rng(rng.randrange(2**32)).normal(0, rng.uniform(2, 9), a.shape)
    if rng.random() < 0.25:  # tinte
        a = a * np.array([rng.uniform(0.9, 1.1) for _ in range(3)], np.float32)
    out = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    if rng.random() < 0.5:
        buf = io.BytesIO()
        out.save(buf, "JPEG", quality=rng.randint(25, 95))
        out = Image.open(buf).convert("RGB")
    return out, S2


def crop_squares(board: Image.Image, S: int) -> np.ndarray:
    """Recorte de las 64 casillas (fila 0 = arriba). Misma geometría que `scanner/recognize.ts`. → (64, 32, 32) uint8 gris."""
    m = MARGIN * S
    pad = int(math.ceil(m)) + 1
    arr = np.pad(np.asarray(board.convert("L")), pad, mode="edge")
    im = Image.fromarray(arr)
    out = np.empty((64, CROP, CROP), np.uint8)
    for r in range(8):
        for c in range(8):
            x0, y0 = pad + c * S - m, pad + r * S - m
            side = S + 2 * m
            out[r * 8 + c] = np.asarray(im.resize((CROP, CROP), Image.BILINEAR, box=(x0, y0, x0 + side, y0 + side)))
    return out


def sample_board(rng: random.Random, sets: list[str]) -> tuple[np.ndarray, np.ndarray]:
    """Un tablero aleatorio → (64,32,32 uint8, 64 etiquetas int)."""
    labels = random_position(rng)
    S = rng.randint(40, 96)
    pieces = piece_set(rng.choice(sets))
    board, S2 = degrade(rng, render_board(rng, labels, pieces, S), S)
    return crop_squares(board, S2), np.array([LABELS.index(l) for l in labels], np.int64)


if __name__ == "__main__":
    import sys

    sets = rasterize_all()
    print(f"{len(sets)} sets rasterizados: {' '.join(sets)}")
    if "--preview" in sys.argv:
        rng = random.Random(7)
        tiles = []
        for _ in range(6):
            labels = random_position(rng)
            S = 64
            b = render_board(rng, labels, piece_set(rng.choice(sets)), S)
            tiles.append(degrade(rng, b, S)[0].resize((256, 256)))
        sheet = Image.new("RGB", (256 * 3, 256 * 2))
        for i, t in enumerate(tiles):
            sheet.paste(t, ((i % 3) * 256, (i // 3) * 256))
        sheet.save(ROOT / "data" / "preview.png")
        print("preview guardado")
