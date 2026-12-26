"""Exporta un checkpoint (.pt) a ONNX. Uso: python export.py data/model.pt ../web/public/models/board-squares.onnx"""
import sys
from pathlib import Path

import torch

from train import Net

src, dst = sys.argv[1], Path(sys.argv[2])
ck = torch.load(src, map_location="cpu")
m = Net(tuple(ck["w"])) if "w" in ck else Net()
m.load_state_dict(ck["state"] if "w" in ck else ck)
m.eval()
dst.parent.mkdir(parents=True, exist_ok=True)
torch.onnx.export(m, torch.zeros(1, 1, 32, 32), str(dst), input_names=["squares"], output_names=["logits"],
                  dynamic_axes={"squares": {0: "n"}, "logits": {0: "n"}}, opset_version=17, dynamo=False)
print(f"ONNX: {dst} ({dst.stat().st_size/1024:.0f} KB)")
