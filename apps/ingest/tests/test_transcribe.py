import pytest

from ajedrez_ingest.pipeline import ingest_file
from ajedrez_ingest.readers.subtitles import parse_cues
from ajedrez_ingest.transcribe import Segment, Transcriber, clean_segments, is_media, segments_to_srt


def test_srt_se_puede_leer_de_vuelta():
    srt = segments_to_srt([Segment(0, 2.5, " Hoy vemos la italiana. "), Segment(3725.04, 3730, "peón e4")])
    assert "00:00:00,000 --> 00:00:02,500" in srt and "01:02:05,040 --> 01:02:10,000" in srt.replace("3730", "")
    cues = parse_cues(srt)
    assert [c[2] for c in cues] == ["Hoy vemos la italiana.", "peón e4"] and cues[1][0] == 3725.04


def test_filtra_alucinaciones_y_vacios():
    segs = [Segment(0, 1, "caballo f3"), Segment(1, 2, "  "), Segment(2, 3, "Subtítulos realizados por la comunidad de Amara.org"),
            Segment(3, 4, "¡Suscríbete al canal!")]
    assert [s.text for s in clean_segments(segs)] == ["caballo f3"]


def test_reconoce_medios_y_add_los_rechaza_con_pista(tmp_path, con):
    assert is_media("a/b/Clip.MP4") and is_media("x.m4a") and not is_media("x.srt")
    f = tmp_path / "reel.mp4"
    f.write_bytes(b"x")
    with pytest.raises(ValueError, match="transcribe"):
        ingest_file(con, f)


class _Fake(Transcriber):
    """Transcriber sin cargar Whisper, para probar el respaldo a CPU."""

    def __init__(self):
        self.device, self.model_name, self.language, self.log = "cuda", "x", "es", lambda m: None
        self.calls = []
        self._model = object()

    def _load(self):
        self.calls.append(("load", self.device))
        return object()

    def _run(self, path):
        self.calls.append(("run", self.device))
        if self.device == "cuda":
            raise RuntimeError("Library cublas64_12.dll is not found or cannot be loaded")
        return [Segment(0, 1, "e4 e5")], 1.0


def test_si_la_gpu_falla_sigue_en_cpu():
    t = _Fake()
    segs, _ = t.transcribe("a.wav")
    assert segs[0].text == "e4 e5" and t.device == "cpu"
    assert t.calls == [("run", "cuda"), ("load", "cpu"), ("run", "cpu")]


def test_error_de_cpu_no_se_traga():
    t = _Fake()
    t.device = "cpu"
    t._run = lambda p: (_ for _ in ()).throw(RuntimeError("audio roto"))
    with pytest.raises(RuntimeError, match="audio roto"):
        t.transcribe("a.wav")
