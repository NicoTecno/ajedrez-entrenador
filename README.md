# Ajedrez · Entrenador

App local-first para aprender ajedrez hasta nivel avanzado: análisis con Stockfish, entrenamiento por módulos, base de conocimiento propia y Coach IA opcional.

## Cómo correrlo

```powershell
npm install
npm run dev      # http://localhost:5173
npm test         # tests del núcleo (@ajedrez/core)
npm run build
```

Requiere Node 20+. Stockfish 19 (lite, WASM) se copia solo a `apps/web/public/engine` al iniciar.

## Estructura

| Ruta | Qué es |
|---|---|
| `apps/web` | Frontend React + Vite + Tailwind. Tablero con chessground. |
| `packages/core` | Lógica pura en TypeScript, sin UI: evaluación, clasificación de jugadas, ACPL, PGN. Se reutiliza en mobile. |
| `apps/ingest` | App auxiliar en Python: ingesta de libros/PGN/transcripciones a una base de conocimiento local, con validación de jugadas. Ver su README. |
| `data/` | Material propio (libros, PGN, transcripciones). Ignorado por git. |

## Decisiones

- **Stockfish calcula, el LLM solo explica.** El Coach (opcional) recibe hechos del motor y la base de conocimiento; nunca calcula jugadas.
- Clasificación de errores por **caída de probabilidad de victoria**, no por centipeones crudos.
- Proveedores intercambiables (`EngineProvider`, y luego `Coach`, `Knowledge`, `Vision`) para activar o desactivar módulos.
- Uso personal. Stockfish y chessground son GPL-3.
- Mobile: la misma web empaquetada como APK (PWA/TWA o Capacitor). Una app Kotlin nativa obligaría a reescribir la UI.

## Estado por fases

- [x] **Fase 0**: monorepo, tokens de diseño claro/oscuro, interfaces del motor.
- [x] **Fase 1 (en curso)**: tablero, Stockfish, barra de evaluación, flechas MultiPV, historial navegable, importar PGN, revisión con precisión/ACPL/errores.
- [x] **Fase 2**: aperturas + repetición espaciada (FSRS): repertorio como grafo con transposiciones, trampas/desvíos/refutaciones, entrenamiento, explorador, añadir líneas propias, nombres ECO (datos CC0 de lichess-org/chess-openings; regenerar con `packages/core/scripts/build-eco.mjs`).
- [x] **Fase 3**: tácticas y finales.
  - *Tácticas*: ~14.000 puzzles reales de Lichess (CC0) agrupados en 6 áreas y ~50 temas; dificultad adaptativa (rating tipo Elo), pistas, mate alternativo aceptado, repaso espaciado (FSRS) de los fallados. Regenerar con `node packages/core/scripts/build-puzzles.mjs <lichess_db_puzzle.csv.zst>` (descarga: https://database.lichess.org/#puzzles).
  - *Finales*: 11 posiciones fundamentales (mates básicos, peones, torres, alfil equivocado) contra Stockfish, con aviso de "soltaste la victoria", pista, deshacer y progreso. Cada posición se verifica con el motor: `node packages/core/scripts/verify-endgames.mjs 22`.
- [x] **Fase 4**: ingesta y base de conocimiento (`apps/ingest`): PDF, EPUB, PGN, subtítulos y texto; validación de jugadas con python-chess y cuarentena; índice por posición (mismo EPD que la app); búsqueda BM25 + vectorial opcional; API local. Transcripción de audio/video con Whisper (GPU). Falta: OCR de PDF escaneados.
- [x] **Fase 5**: modo **Chequeo** (sección "Chequeo"): jugás una partida completa contra Stockfish con fuerza recortada (9 niveles, `packages/core/src/data/bots.json`) y al terminar recibís un **informe**: precisión y ACPL, errores por fase (apertura / medio juego / final), momentos críticos con la jugada mejor dibujada sobre el tablero, etiquetas del error (dejó material, mate, ventaja desperdiciada), qué módulo entrenar (con botón) y sugerencia de subir o bajar de nivel. Guarda un historial local.
  - **Ayuda** a elegir al empezar: *Sin ayuda* (el chequeo real), *Pista a pedido* (primero la pieza, luego la jugada) o *Mejor jugada en vivo* (flecha + barra de evaluación). Las jugadas hechas con ayuda **no cuentan** para la precisión del informe.
  - El Elo de los niveles es **aproximado**: es Stockfish limitado (`UCI_Elo` desde 1400; por debajo, `Skill Level` + profundidad baja + jugadas al azar ocasionales), no una medición de rating humano. `node packages/core/scripts/check-bots.mjs` comprueba que los niveles estén ordenados por fuerza.
  - Sin reloj en esta versión. Posible a futuro: bots "humanos" tipo Maia para niveles bajos más naturales.
- [x] **Fase 6**: **Coach IA** (pestaña "Coach" del panel de Análisis, también desde el Rail): chat sobre la posición que estás mirando, con streaming. Principio: **Stockfish calcula, el modelo solo explica**.
  - Funciona con cualquier servidor compatible con OpenAI; probado con **LM Studio** (`http://localhost:1234/v1`, activar el servidor en la pestaña *Developer* con CORS). También sirve Ollama (`http://localhost:11434/v1`) o una API key propia. Se configura en *Ajustes* dentro del panel; detecta los modelos solo y descarta los de embeddings.
  - Al preguntar, el modelo recibe un bloque de **hechos del motor** (evaluación, mejor jugada y variantes en SAN, material, fase, apertura, última jugada y su clasificación en la revisión) y un prompt que le prohíbe inventar jugadas o cifras. Después un **verificador** marca en la respuesta cualquier jugada citada que no sea legal en las posiciones del análisis (no juzga si es buena: solo detecta las imposibles).
  - Preguntas rápidas (*Explicá la posición*, *¿Cuál es el plan?*, *¿Por qué fue un error?*) y botón **"Explicar con el Coach"** en el informe del Chequeo, que abre Análisis en la jugada y pregunta sola.
  - Opcional: *Usar mis libros y videos como apoyo* trae fragmentos de la base de la Fase 4 (`ajedrez-ingest serve`) y los cita por fuente.
  - Límite conocido: el modelo puede razonar mal sobre las *ideas* (el verificador no lo detecta); la calidad depende del modelo elegido.
- [x] **Fase 7**: **Escáner** (sección "Escáner"): imagen → posición editable → Analizar / Explicar con el Coach. Todo corre en el navegador, sin enviar nada afuera.
  - Flujo: elegir/arrastrar/pegar (Ctrl+V) una imagen o sacar foto → detecta el tablero solo (si no está seguro lo dice y te deja 4 esquinas para arrastrar) → *Reconocer* → tablero editable con las casillas dudosas marcadas en amarillo, turno, enroque, orientación (¿negras abajo?) y validación (falta un rey, peones en la 1ª/8ª fila, rey rival en jaque, demasiadas piezas…).
  - Motor: un clasificador pequeño (CNN de 13 clases por casilla, ~300 mil parámetros, ONNX ejecutado con `onnxruntime-web`/WASM, se descarga recién al usar el escáner) entrenado con **tableros sintéticos** dibujados con 38 sets de piezas de Lichess, temas de tablero, coordenadas, resaltados, flechas, estilo de libro (gris/rayado) y degradaciones (reducción, desenfoque, JPEG, esquinas imperfectas).
  - **Alcance honesto**: sirve para capturas de pantalla y diagramas de libros/PDF (2D, de frente). Probado: captura de la propia app en medio juego (flechas, resaltados, página completa: FEN exacta, 0 dudas), diagrama de libro Batsford (64/64). Con un grabado de 1911 (26 px por casilla, peones diminutos) falla en ~12 casillas: la app lo marca ("9 reyes negros", casillas amarillas) y se corrige a mano. En estilos de piezas muy distintos a los de entrenamiento, esperá correcciones. **Las fotos de tableros físicos en perspectiva NO funcionan** con este modelo (probado: resultado inservible, la app lo avisa); harían falta fotos reales para entrenarlo.
  - Licencia: el modelo se entrenó con sets de piezas de licencias mixtas (CC BY-SA, GPL…), así que queda **solo para uso personal**; no lo redistribuyas.
  - Reentrenar (`apps/scanner`, entorno propio con PyTorch): `python tools/fetch_pieces.py` → `python synth.py` (rasteriza y valida los sets) → `python train.py --steps 10000 --workers 8 --width 32,64,128 --save data/model.pt` → `python export.py data/model.pt ../web/public/models/board-squares.onnx`. `diagnose.py` mide la precisión bajo degradaciones controladas y `make_golden.py` regenera el fixture del test de paridad Python↔TS del recorte de casillas.
- [ ] Fase 8: Android (APK)
