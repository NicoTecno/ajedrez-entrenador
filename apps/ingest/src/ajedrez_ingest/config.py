from __future__ import annotations

import os
from pathlib import Path


def repo_root() -> Path:
    # apps/ingest/src/ajedrez_ingest/config.py -> raíz del monorepo
    return Path(__file__).resolve().parents[4]


def data_dir() -> Path:
    env = os.environ.get("AJEDREZ_DATA")
    return Path(env) if env else repo_root() / "data"


def kb_path() -> Path:
    return data_dir() / "kb" / "kb.sqlite"
