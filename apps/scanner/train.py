"""Entrena el clasificador de casillas con tableros sintéticos y lo exporta a ONNX.

Ejemplos (desde apps/scanner, con el venv):
  python train.py --steps 6000 --holdout merida,leipzig,staunty,pirouetti,kosal,gioco,reillycraig,horsey
  python train.py --steps 12000 --export ../web/public/models/board-squares.onnx      (entrenamiento final con todos los sets)
"""
from __future__ import annotations

import argparse
import random
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import DataLoader, IterableDataset, get_worker_info

import synth

ROOT = Path(__file__).resolve().parent


class Net(nn.Module):
    """Entrada: (N,1,32,32) en escala 0..255. Salida: 13 logits (vacía + 12 piezas). ~0.2 M parámetros."""

    def __init__(self, w=(24, 48, 96)):
        super().__init__()

        def block(i, o):
            return nn.Sequential(nn.Conv2d(i, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))

        self.f = nn.Sequential(
            block(1, w[0]), block(w[0], w[0]), nn.MaxPool2d(2),
            block(w[0], w[1]), block(w[1], w[1]), nn.MaxPool2d(2),
            block(w[1], w[2]), block(w[2], w[2]), nn.MaxPool2d(2),
        )
        self.head = nn.Sequential(nn.Flatten(), nn.Dropout(0.2), nn.Linear(w[2] * 16, len(synth.LABELS)))

    def forward(self, x):
        x = x / 255.0
        m = x.mean((1, 2, 3), keepdim=True)
        sd = x.std((1, 2, 3), keepdim=True)
        return self.head(self.f((x - m) / (sd + 0.05)))


class Boards(IterableDataset):
    def __init__(self, sets: list[str], n: int, seed: int | None):
        self.sets, self.n, self.seed = sets, n, seed

    def __iter__(self):
        info = get_worker_info()
        wid, nw = (info.id, info.num_workers) if info else (0, 1)
        base = self.seed if self.seed is not None else int(time.time() * 1000) % 10**9
        rng = random.Random(base * 31 + wid)
        for _ in range(self.n // nw):
            x, y = synth.sample_board(rng, self.sets)
            yield torch.from_numpy(x), torch.from_numpy(y)


def evaluate(model: nn.Module, X: torch.Tensor, Y: torch.Tensor, dev: str) -> dict:
    model.eval()
    preds = []
    with torch.no_grad():
        for i in range(0, len(X), 4096):
            preds.append(model(X[i:i + 4096].to(dev).float().unsqueeze(1)).argmax(1).cpu())
    p = torch.cat(preds)
    ok = p == Y
    boards = ok.view(-1, 64).all(1).float().mean().item()
    per_class = {synth.LABELS[c]: (ok[Y == c].float().mean().item() if (Y == c).any() else float("nan")) for c in range(len(synth.LABELS))}
    model.train()
    return {"square": ok.float().mean().item(), "board": boards, "per_class": per_class}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--steps", type=int, default=6000)
    ap.add_argument("--boards", type=int, default=32, help="tableros por paso (x64 casillas)")
    ap.add_argument("--lr", type=float, default=3e-3)
    ap.add_argument("--holdout", default="", help="sets de piezas reservados para validar (no se usan al entrenar)")
    ap.add_argument("--val-boards", type=int, default=400)
    ap.add_argument("--workers", type=int, default=14)
    ap.add_argument("--width", default="24,48,96", help="canales de las 3 etapas")
    ap.add_argument("--export", default="")
    ap.add_argument("--save", default=str(ROOT / "data" / "model.pt"))
    a = ap.parse_args()

    dev = "cuda" if torch.cuda.is_available() else "cpu"
    all_sets = synth.available_sets()
    hold = [s for s in a.holdout.split(",") if s]
    train_sets = [s for s in all_sets if s not in hold]
    val_sets = hold or all_sets
    print(f"entreno con {len(train_sets)} sets; valido con {len(val_sets)}{' (RESERVADOS)' if hold else ' (los mismos: no mide generalización)'}")

    # Validación fija (misma semilla → comparable entre corridas).
    vr = random.Random(12345)
    vx, vy = zip(*(synth.sample_board(vr, val_sets) for _ in range(a.val_boards)))
    VX = torch.from_numpy(np.concatenate(vx)); VY = torch.from_numpy(np.concatenate(vy))

    width = tuple(int(v) for v in a.width.split(','))
    model = Net(width).to(dev)
    print(f"parámetros: {sum(p.numel() for p in model.parameters()):,}")
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=0.02)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=a.lr, total_steps=a.steps, pct_start=0.1)
    dl = DataLoader(Boards(train_sets, a.steps * a.boards, None), batch_size=a.boards, num_workers=a.workers, prefetch_factor=4, persistent_workers=False)

    t0, run = time.time(), 0.0
    for step, (x, y) in enumerate(dl, 1):
        x = x.view(-1, 1, 32, 32).to(dev, non_blocking=True).float()
        y = y.view(-1).to(dev, non_blocking=True)
        with torch.autocast(dev, dtype=torch.bfloat16, enabled=dev == "cuda"):
            loss = F.cross_entropy(model(x), y, label_smoothing=0.05)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        opt.step()
        sched.step()
        run = 0.98 * run + 0.02 * loss.item() if step > 1 else loss.item()
        if step % 500 == 0 or step == a.steps:
            m = evaluate(model, VX, VY, dev)
            print(f"paso {step:5d}/{a.steps}  loss {run:.3f}  val: casilla {m['square']*100:.2f}%  tablero completo {m['board']*100:.1f}%  [{time.time()-t0:.0f}s]", flush=True)
        if step >= a.steps:
            break

    m = evaluate(model, VX, VY, dev)
    print("por clase:", " ".join(f"{k}:{v*100:.1f}" for k, v in m["per_class"].items()))
    Path(a.save).parent.mkdir(parents=True, exist_ok=True)
    torch.save({'w': list(width), 'state': model.state_dict()}, a.save)

    if a.export:
        model.eval().cpu()
        out = Path(a.export)
        out.parent.mkdir(parents=True, exist_ok=True)
        torch.onnx.export(
            model, torch.zeros(1, 1, 32, 32), str(out), input_names=["squares"], output_names=["logits"],
            dynamic_axes={"squares": {0: "n"}, "logits": {0: "n"}}, opset_version=17, dynamo=False,
        )
        print(f"ONNX: {out} ({out.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    main()
