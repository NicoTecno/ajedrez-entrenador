from ajedrez_ingest.chesstext import Analyzer, detect_dialect, epd_of
from ajedrez_ingest.spoken import spoken_to_san
import chess


def run(text, dialect="en", an=None):
    return (an or Analyzer(dialect)).analyze(text)


def test_linea_verificada_con_posiciones():
    i = run("La Ruy López: 1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 es la línea principal.")
    assert i.state == "verified" and i.plies == 6
    b = chess.Board()
    for san in "e4 e5 Nf3 Nc6 Bb5 a6".split():
        b.push_san(san)
    assert (epd_of(b), True) in i.positions  # la posición final se marca como "de la que se habla"


def test_jugada_ilegal_va_a_cuarentena():
    i = run("1.e4 e5 2.Nf6 Nc6")
    assert i.state == "invalid"
    assert i.reasons[0].startswith("Jugada ilegal 'Nf6'")


def test_sin_anclar_no_se_descarta_ni_se_indexa():
    i = run("En la posición, tras 12.Nf3 Nc6 13.Bb5 las negras sufren.")
    assert i.state == "unanchored" and i.positions == []


def test_continuacion_entre_fragmentos():
    an = Analyzer("en")
    assert an.analyze("1.e4 e5 2.Nf3 Nc6").state == "verified"
    seg = an.analyze("Ahora 3.Bb5 a6 4.Ba4")
    assert seg.state == "verified" and seg.positions
    # si no cuadra no es error: puede ser otra rama
    assert an.analyze("y también 5.Qh8 Nf6").state == "unanchored"


def test_variantes_y_comentarios_numericos():
    i = run("1.e4 e5 2.Nf3 (2.f4 exf4 3.Nf3) 2...Nc6 3.Bb5!? a6")
    assert i.state == "verified" and i.plies >= 9


def test_enroque_con_ceros_y_resultado():
    i = run("1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.0-0 Be7 1-0")
    assert i.state == "verified"


def test_figuras_unicode():
    assert run("1.♘f3 d5 2.♙c4").state == "verified"
    assert run("1.♘f3 d5 2.♘e5 ♘f6", "en").state == "verified"


def test_promocion_y_captura_con_dos_puntos():
    i = run("1.e4 d5 2.exd5 c6 3.dxc6 Nf6 4.cxb7 Bd7 5.bxa8=Q")
    assert i.state == "verified"


def test_notacion_espanola():
    i = Analyzer("es").analyze("1.e4 e5 2.Cf3 Cc6 3.Ab5 a6 4.Aa4 Cf6 5.0-0 Ae7")
    assert i.state == "verified" and i.plies == 10
    # promoción con letra de dama
    assert Analyzer("es").analyze("1.e4 d5 2.exd5 c6 3.dxc6 Cf6 4.cxb7 Ad7 5.bxa8D").state == "verified"


def test_notacion_alemana_y_francesa():
    assert Analyzer("de").analyze("1.e4 e5 2.Sf3 Sc6 3.Lb5 a6").state == "verified"
    assert Analyzer("fr").analyze("1.e4 e5 2.Cf3 Cc6 3.Fb5 a6").state == "verified"


def test_deteccion_de_notacion():
    es = ["1.e4 e5 2.Cf3 Cc6 3.Ab5 a6 4.Aa4 Cf6", "1.d4 d5 2.c4 e6 3.Cc3 Cf6 4.Ag5"]
    en = ["1.e4 e5 2.Nf3 Nc6 3.Bb5 a6", "1.d4 d5 2.c4 e6 3.Nc3 Nf6"]
    assert detect_dialect(es)[0] == "es"
    assert detect_dialect(en)[0] == "en"
    assert detect_dialect(["sólo texto sin jugadas"])[0] == "en"


def test_notacion_mal_elegida_se_detecta_como_invalida():
    # "Rf3" en español es el REY: ilegal en la posición inicial tras 1.e4 e5
    assert Analyzer("es").analyze("1.e4 e5 2.Rf3").state == "invalid"


def test_texto_sin_jugadas_ni_falsos_positivos():
    for t in ["El peón de a1 y el alfil de h8 dominan.", "Capítulo 3. Fianchetto y planes. Págs. 12-15.", "Puntaje 3.5 de 5, resultado 1-0 en 12 jugadas"]:
        assert run(t).state in ("none",), t


def test_largo_algebraico():
    assert run("1.e2-e4 e7-e5 2.Ng1-f3 Nb8-c6").state == "verified"


def test_parentesis_de_prosa_no_rompen():
    i = run("1.e4 e5 2.Nf3 (ver el capítulo 4) y sigue")
    assert i.state == "verified" and i.plies == 3


# ---- lenguaje hablado
def test_spoken_basico():
    assert spoken_to_san("caballo f tres") == "Cf3"
    assert spoken_to_san("peón e cuatro") == "e4"
    assert spoken_to_san("alfil toma e cinco") == "Axe5"
    assert spoken_to_san("enroque corto y luego enroque largo") == "O-O y luego O-O-O"
    assert spoken_to_san("de tres maneras") == "de tres maneras"  # "de" sin contexto no es columna


def test_spoken_con_casillas_escritas():
    # así lo transcribe Whisper: "peón e4, caballo f3, alfil toma e5"
    assert spoken_to_san("peón e4, peón e5. Caballo f3, caballo c6.") == "e4 e5 Cf3 Cc6"
    assert spoken_to_san("alfil toma e5") == "Axe5"
    assert spoken_to_san("el rey está en g1") == "el rey está en g1"  # "rey" sin casilla pegada no es jugada


def test_spoken_valida_desde_el_inicio():
    text = spoken_to_san("peón e cuatro, peón e cinco, caballo f tres, caballo c seis, alfil b cinco")
    i = Analyzer("es", speech=True).analyze(text)
    assert i.state == "verified" and i.plies == 5


def test_spoken_a_mitad_de_partida_queda_sin_anclar():
    i = Analyzer("es", speech=True).analyze("e4 e5 Cf3 Cc6")  # legal desde el inicio
    assert i.state in ("verified",)
    j = Analyzer("es", speech=True).analyze("Ag5 Cd7 Dd2 h6")  # ilegal desde el inicio, pero puede ser mitad de partida
    assert j.state == "unanchored"


def test_deteccion_resiste_una_errata():
    # El libro está en español; una errata ("2.Cf6") no debe inclinar la balanza hacia inglés.
    libro = [
        "La Ruy López nace tras 1.e4 e5 2.Cf3 Cc6 3.Ab5, que presiona a e5.",
        "Las negras suelen responder 3...a6 4.Aa4 Cf6 5.0-0 Ae7 6.Te1 b5 7.Ab3 d6.",
        "Cuidado con la errata: 1.e4 e5 2.Cf6 Cc6 es ilegal.",
    ]
    assert detect_dialect(libro)[0] == "es"
