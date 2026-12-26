# ajedrez-ingest

Convierte tus libros, partidas PGN y transcripciones de videos en una **base de conocimiento local** (SQLite)
que después consulta el Coach IA. Todo corre en tu máquina.

La regla de fondo: **una jugada sólo se da por buena si se puede reproducir en el tablero.** Todo lo que
contiene jugadas ilegales (errata, mal OCR, notación mal leída) va a **cuarentena** y no entra a la búsqueda
hasta que lo corrijas o lo aceptes a mano.

## Instalar

```powershell
cd apps/ingest
python -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[dev]"
.\.venv\Scripts\python -m pytest          # 38 tests
```

Los comandos de abajo asumen `.\.venv\Scripts\ajedrez-ingest` (o activá el entorno). La base se guarda en
`data/kb/kb.sqlite` (ignorada por git); cambiá la carpeta con la variable `AJEDREZ_DATA`.

## Transcribir videos y audios (Whisper)

Para los reels y videos: transcribe con [faster-whisper](https://github.com/SYSTRAN/faster-whisper), guarda un `.srt`
en `data/transcripts/` y lo agrega a la base. Anda con GPU NVIDIA (probado en RTX 5070) y, si falla, sigue en CPU.

```powershell
.\.venv\Scripts\python -m pip install -e ".[transcribe]"      # una vez (incluye las DLLs de CUDA, ~1 GB)
ajedrez-ingest transcribe reels\                               # una carpeta o archivos (mp4, mkv, mov, webm, mp3, m4a, wav…)
ajedrez-ingest transcribe clip.mp4 --title "Italiana" --model small    # modelo más chico/rápido
```

- Modelo por defecto: `large-v3-turbo` (~1,6 GB, se descarga la primera vez a la caché de Hugging Face). Un reel de
  17 s tardó ~3 s en la GPU.
- Si el `.srt` ya existe, lo reutiliza (`--force` para rehacerlo); `--no-ingest` sólo genera el `.srt`.
- Le pasa a Whisper un vocabulario de ajedrez para que escriba "caballo f3" en vez de inventar palabras, descarta sus
  frases fantasma sobre silencio ("Subtítulos por Amara.org") y luego las jugadas habladas pasan por la validación.
- Si ya tenés subtítulos o transcripciones, no hace falta: `add` los acepta directo.

## Uso

```powershell
ajedrez-ingest add libros\ruy_lopez.epub --title "Ruy López"     # también PDF, PGN, SRT/VTT, TXT/MD o una carpeta
ajedrez-ingest list
ajedrez-ingest search "defensa berlinesa"
ajedrez-ingest search --fen "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"
ajedrez-ingest quarantine list                                   # revisar lo sospechoso
ajedrez-ingest quarantine show 8
ajedrez-ingest quarantine fix 8 --text "texto corregido"        # revalida; si pasa, entra al índice
ajedrez-ingest quarantine accept 8                               # aceptarlo tal cual
ajedrez-ingest quarantine drop 8
ajedrez-ingest serve                                             # API local en http://127.0.0.1:8765
```

## Qué hace con cada formato

| Formato | Cómo se lee |
|---|---|
| **PGN** | Cada partida se valida con python-chess. Las comentadas se guardan **un fragmento por comentario, indexado por la posición exacta** que comenta. Las partidas con jugadas ilegales van a cuarentena. |
| **PDF** | Texto por bloques de página; descarta encabezados/pies repetidos y números de página; une palabras cortadas. Avisa si parece un escaneo. |
| **EPUB** | Capítulos en orden de lectura (sólo librería estándar). |
| **SRT / VTT** | Agrupa subtítulos en ventanas de ~75 s con su minuto; descarta las líneas repetidas de los subtítulos automáticos. |
| **TXT / MD** | Párrafos; los `#` marcan la ubicación. |

## Cómo valida las jugadas

1. **Notación**: lee inglesa (`Nf3`), española (`Cf3`, `Ad3`, `Tf1`, `Dd1`, `Rg1`), alemana, francesa, figuras (`♘f3`),
   enroque con ceros, largo algebraico y promociones. Con `--notation auto` (por defecto) prueba cada una y se queda
   con la que explica mejor el texto.
2. **Líneas**: busca secuencias numeradas (`1.e4 e5 2.Cf3 (2.f4) 2...Cc6`), con variantes.
3. **Anclaje** — cada línea queda en uno de estos estados:
   - **verificada**: empieza en `1.` (posición inicial) o continúa una línea ya verificada del mismo documento, y se
     reproduce entera. Se indexan todas sus posiciones.
   - **sin anclar**: empieza a mitad de partida ("tras 12.Cbd2…") y no hay de dónde partir. Se conserva marcada y sin
     posiciones: no se puede comprobar, pero tampoco se descarta.
   - **inválida**: anclada pero con una jugada ilegal → **cuarentena**, con la posición y la jugada.
4. **Videos**: se convierte lo hablado ("caballo f tres", "enroque corto") a notación. Nunca se manda a cuarentena
   por jugadas, porque una transcripción puede empezar a mitad de partida y Whisper se equivoca; queda *verificada*
   si la secuencia es legal desde el inicio, o *sin anclar*.

La clave de posición es el mismo EPD que usa el resto de la app (FEN sin contadores), comprobado contra chess.js,
incluido en passant.

## Búsqueda

BM25 (SQLite FTS5, sin tildes) **+** vectorial opcional **+** coincidencia exacta de posición, fusionados por RRF. El
resultado trae el estado de verificación para que el Coach sepa cuánto fiarse.

Los embeddings son opcionales (la búsqueda de texto funciona sin ellos):

```powershell
ollama pull bge-m3            # multilingüe, ~1,2 GB
ajedrez-ingest embed
```

## API local (para la app web / Coach)

`ajedrez-ingest serve` abre una API de sólo lectura, sólo en `127.0.0.1`, con CORS para `localhost:5173`:

- `GET /api/health`
- `GET /api/sources`
- `GET /api/search?q=texto&fen=<FEN>&k=8&kind=book&source=<id>`

## Límites conocidos

- **PDF escaneado**: necesita OCR (no soportado todavía; el aviso lo dice).
- **Fuentes con figuras propias** (algunos libros de ChessBase mapean las piezas a caracteres raros): esas jugadas
  fallarán la validación y quedarán en cuarentena en lugar de entrar mal. Pasá un ejemplo y se agrega el mapeo.
- **PDF a dos columnas**: el orden de lectura puede mezclarse.
- **Diagramas e imágenes** no se leen.
- **Transcripción**: Whisper se equivoca con casillas parecidas ("b4" / "d4") o si hay música encima; por eso lo hablado
  nunca se marca como verificado sin reproducirlo en el tablero. Una jugada mal oída que es legal igual pasa: revisá
  los videos importantes.
