"""Transcribe audio/video a subtítulos (.srt) con faster-whisper, listos para ingerir.

Requiere el extra opcional:  pip install -e ".[transcribe]"
En Windows con GPU NVIDIA, las DLLs de CUDA vienen de los paquetes pip `nvidia-*` del propio entorno
(no hace falta instalar el toolkit de CUDA). Si la GPU falla, sigue solo en CPU.
"""
from __future__ import annotations

import glob
import os
import re
import site
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

MEDIA_SUFFIXES = {".mp4", ".mkv", ".mov", ".webm", ".avi", ".m4v", ".mp3", ".m4a", ".wav", ".ogg", ".opus", ".flac", ".aac"}
DEFAULT_MODEL = "large-v3-turbo"
# Orienta a Whisper hacia el vocabulario de ajedrez (y a escribir las jugadas como "caballo f3").
CHESS_PROMPT = ("Partida de ajedrez. Jugadas: peón e4, caballo f3, alfil c4, torre e1, dama d1, rey g1, "
                "peón toma d5, enroque corto, enroque largo, jaque, mate.")
# Textos que Whisper inventa sobre silencio o música.
HALLUCINATIONS = re.compile(r"amara\.org|subt[ií]tulos (realizados|por)|suscr[ií]b|gracias por ver|thanks for watching", re.I)


class TranscribeUnavailable(RuntimeError):
    pass


@dataclass
class Segment:
    start: float
    end: float
    text: str


def is_media(path: Path | str) -> bool:
    return Path(path).suffix.lower() in MEDIA_SUFFIXES


def _ts(t: float) -> str:
    ms = round(t * 1000)
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def segments_to_srt(segments: list[Segment]) -> str:
    out = []
    for i, s in enumerate(segments, 1):
        out.append(f"{i}\n{_ts(s.start)} --> {_ts(s.end)}\n{s.text.strip()}\n")
    return "\n".join(out)


def clean_segments(segments: list[Segment]) -> list[Segment]:
    return [s for s in segments if s.text.strip() and not HALLUCINATIONS.search(s.text)]


def register_cuda_dlls() -> list[str]:
    """Hace visibles las DLLs de CUDA instaladas por pip (nvidia-cublas-cu12, nvidia-cudnn-cu12) en Windows."""
    added: list[str] = []
    if os.name != "nt":
        return added
    for sp in site.getsitepackages():
        for d in glob.glob(os.path.join(sp, "nvidia", "*", "bin")):
            os.add_dll_directory(d)
            os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")
            added.append(d)
    return added


class Transcriber:
    def __init__(self, model: str = DEFAULT_MODEL, device: str = "auto", language: str = "es",
                 log: Callable[[str], None] = print):
        try:
            import ctranslate2
            from faster_whisper import WhisperModel
        except ImportError as e:
            raise TranscribeUnavailable(
                'Falta faster-whisper. Instalalo con:  pip install -e ".[transcribe]"  (dentro de apps/ingest)') from e
        register_cuda_dlls()
        self._Model = WhisperModel
        self.model_name, self.language, self.log = model, language, log
        if device == "auto":
            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        self.device = device
        self._model = None  # se carga recién al transcribir algo (si todo está hecho, no se carga)

    def _load(self):
        ctype = "float16" if self.device == "cuda" else "int8"
        self.log(f"Cargando modelo {self.model_name} en {self.device} ({ctype})… la primera vez se descarga.")
        return self._Model(self.model_name, device=self.device, compute_type=ctype)

    def _run(self, path: Path) -> tuple[list[Segment], float]:
        segs, info = self._model.transcribe(
            str(path), language=self.language, vad_filter=True, beam_size=5,
            initial_prompt=CHESS_PROMPT, condition_on_previous_text=False)
        return [Segment(s.start, s.end, s.text) for s in segs], info.duration  # el generador corre acá

    def transcribe(self, path: Path) -> tuple[list[Segment], float]:
        if self._model is None:
            self._model = self._load()
        try:
            segs, dur = self._run(path)
        except RuntimeError as e:  # los errores de CUDA aparecen recién al transcribir
            if self.device != "cuda":
                raise
            self.log(f"La GPU falló ({str(e)[:90]}). Sigo en CPU, que es más lento.")
            self.device = "cpu"
            self._model = self._load()
            segs, dur = self._run(path)
        return clean_segments(segs), dur


def transcribe_to_srt(tr: Transcriber, media: Path, out_dir: Path, force: bool = False,
                      log: Callable[[str], None] = print) -> tuple[Path, bool]:
    """Devuelve (ruta .srt, ¿se transcribió ahora?). Si ya existe y no hay --force, lo reutiliza."""
    out_dir.mkdir(parents=True, exist_ok=True)
    srt = out_dir / (media.stem + ".srt")
    if srt.exists() and not force:
        return srt, False
    t0 = time.time()
    segs, dur = tr.transcribe(media)
    srt.write_text(segments_to_srt(segs), encoding="utf-8")
    took = time.time() - t0
    log(f"    {len(segs)} segmentos · {dur:.0f} s de audio en {took:.1f} s")
    return srt, True
