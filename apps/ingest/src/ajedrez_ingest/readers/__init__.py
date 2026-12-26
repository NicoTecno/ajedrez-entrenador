"""Lectores: cada uno entrega bloques de texto (párrafos) con su ubicación; el PGN tiene su propio camino."""
from __future__ import annotations

from dataclasses import dataclass


@dataclass
class Block:
    text: str
    loc: str = ""          # "p. 12", "Capítulo 3", "01:20–02:10"
    group: str = ""        # los bloques sólo se juntan dentro del mismo grupo (capítulo / ventana de tiempo)
