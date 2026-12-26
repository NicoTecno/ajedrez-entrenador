"""Genera el fixture de paridad Python↔TS: tablero gris + recortes esperados de `crop_squares`.
Uso: python make_golden.py   (escribe packages/core/src/fixtures/scanner-golden.json)"""
import base64
import json
import random
from pathlib import Path

import numpy as np

import synth

OUT = Path(__file__).resolve().parents[2] / "packages/core/src/fixtures/scanner-golden.json"
rng = random.Random(11)
sets = synth.available_sets()
cases = []
for S in (24, 40):
    board = synth.render_board(rng, synth.random_position(rng), synth.piece_set(rng.choice(sets)), S).convert("L")
    assert board.size == (8 * S, 8 * S), board.size
    crops = synth.crop_squares(board, S)
    cases.append({
        "S": S,
        "board": base64.b64encode(np.asarray(board, np.uint8).tobytes()).decode(),
        "crops": base64.b64encode(crops.tobytes()).decode(),
    })
OUT.write_text(json.dumps({"margin": synth.MARGIN, "crop": synth.CROP, "cases": cases}))
print(f"{OUT} ({OUT.stat().st_size/1024:.0f} KB)")
