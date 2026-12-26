# apps/scanner — entrenamiento del clasificador de casillas

Genera datos sintéticos y entrena el modelo que usa la sección **Escáner** de la app web
(`apps/web/public/models/board-squares.onnx`). Solo uso personal (ver README principal: licencias de los sets de piezas).

```powershell
cd apps/scanner
python -m venv .venv            # Python 3.11; instalar torch (CUDA), numpy, pillow, onnx, onnxruntime, python-chess, resvg-py, tqdm
.venv\Scripts\python tools/fetch_pieces.py     # SVG de piezas (Lichess) → data/pieces
.venv\Scripts\python synth.py [--preview]      # SVG → PNG con resvg y validación → data/pieces_png/_sets.json
.venv\Scripts\python train.py --steps 10000 --workers 8 --width 32,64,128 --save data/model.pt
.venv\Scripts\python export.py data/model.pt ../web/public/models/board-squares.onnx
```

- `train.py --holdout a,b,c` reserva sets de piezas para medir generalización a estilos no vistos (usar ≤ 8 workers en Windows).
- `diagnose.py data/model.pt a,b,c` evalúa con degradaciones controladas (resolución, error de esquinas).
- `make_golden.py` regenera `packages/core/src/fixtures/scanner-golden.json`: el test de TS comprueba que el recorte de casillas
  es igual al de entrenamiento. **Si cambiás `crop_squares` en `synth.py`, cambiá también `cropSquares` en `packages/core/src/scanner.ts`.**
- `synth.validate_set` descarta sets cuyo rasterizado sale roto o cuyas piezas blancas y negras no se distinguen
  (así se encontró que PyMuPDF rasterizaba mal varios SVG y cayó la precisión por 10 puntos).
