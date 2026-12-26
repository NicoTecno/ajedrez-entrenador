"""Diagnóstico: ¿qué factor de la degradación causa los errores? Mide la precisión por casilla y por tablero
con cada degradación por separado sobre sets reservados (o todos). Uso: python diagnose.py data/model_holdout.pt merida,leipzig,..."""
from __future__ import annotations

import random
import sys
from collections import Counter

import numpy as np
import torch
from PIL import Image

import synth
from train import Net


def board_with(rng, sets, *, S=64, S2=None, err=0.0, extras=True, quality=None, blur=0.0):
    labels = synth.random_position(rng)
    pieces = synth.piece_set(rng.choice(sets))
    board = synth.render_board(rng, labels, pieces, S) if extras else synth.render_board(rng, labels, pieces, S)
    S2 = S2 or S
    N = 8 * S
    pad = S // 2
    canvas = Image.new("RGB", (N + 2 * pad, N + 2 * pad), (128, 128, 128))
    canvas.paste(board, (pad, pad))
    jit = lambda: rng.uniform(-err * S, err * S)  # noqa: E731
    corners = [(pad, pad), (pad + N, pad), (pad + N, pad + N), (pad, pad + N)]
    src = [(x + jit(), y + jit()) for x, y in corners]
    N2 = 8 * S2
    co = synth._perspective_coeffs(src, [(0, 0), (N2, 0), (N2, N2), (0, N2)])
    out = canvas.transform((N2, N2), Image.PERSPECTIVE, co, Image.BICUBIC)
    return synth.crop_squares(out, S2), np.array([synth.LABELS.index(l) for l in labels])


def run(model, rng_seed, sets, n, **kw):
    rng = random.Random(rng_seed)
    xs, ys = zip(*(board_with(rng, sets, **kw) for _ in range(n)))
    X = torch.from_numpy(np.concatenate(xs)).cuda().float().unsqueeze(1)
    Y = np.concatenate(ys)
    with torch.no_grad():
        P = model(X).argmax(1).cpu().numpy()
    ok = P == Y
    return ok.mean() * 100, ok.reshape(-1, 64).all(1).mean() * 100, Counter((synth.LABELS[a], synth.LABELS[b]) for a, b in zip(Y[~ok], P[~ok])).most_common(6)


if __name__ == "__main__":
    ck = torch.load(sys.argv[1])
    model = (Net(tuple(ck["w"])) if "w" in ck else Net()).cuda()
    model.load_state_dict(ck["state"] if "w" in ck else ck)
    model.eval()
    sets = sys.argv[2].split(",") if len(sys.argv) > 2 else synth.available_sets()
    n = 150
    print("(casilla %, tablero %)   variante")
    for name, kw in [
        ("limpio 64px", dict()),
        ("limpio 32px", dict(S2=32)),
        ("limpio 20px", dict(S2=20)),
        ("esquinas ±0.06", dict(err=0.06)),
        ("esquinas ±0.15", dict(err=0.15)),
        ("48px + esquinas ±0.06", dict(S2=48, err=0.06)),
    ]:
        sq, bd, conf = run(model, 99, sets, n, **kw)
        print(f"{sq:6.2f} {bd:6.1f}    {name:26s} confusiones: {conf[:4]}")
