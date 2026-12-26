import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { CROP, cropSquares, labelsToGrid, rectifyBoard, type Grid, type Gray, type Quad } from '@ajedrez/core';

/** El modelo y ONNX Runtime se cargan recién la primera vez que se escanea (no pesan en el resto de la app). */
let ready: Promise<{ run: (crops: Uint8Array) => Promise<Float32Array> }> | null = null;

async function load() {
  const ort = await import('onnxruntime-web/wasm');
  ort.env.wasm.wasmPaths = { wasm: wasmUrl };
  ort.env.wasm.numThreads = 1; // sin SharedArrayBuffer: funciona sin cabeceras especiales (y en el APK)
  const res = await fetch(`${import.meta.env.BASE_URL}models/board-squares.onnx`);
  if (!res.ok) throw new Error('No encuentro el modelo del escáner (models/board-squares.onnx).');
  const session = await ort.InferenceSession.create(await res.arrayBuffer(), { executionProviders: ['wasm'] });
  return {
    run: async (crops: Uint8Array) => {
      const input = new ort.Tensor('float32', Float32Array.from(crops), [64, 1, CROP, CROP]);
      const out = await session.run({ squares: input });
      return out.logits!.data as Float32Array;
    },
  };
}

export interface Scan { grid: Grid; /** Confianza (0–1) de cada casilla. */ conf: number[] }

/** Imagen en gris + esquinas del tablero → posición reconocida. */
export async function scanBoard(gray: Gray, quad: Quad): Promise<Scan> {
  const { board, S } = rectifyBoard(gray, quad);
  const crops = cropSquares(board, S);
  const logits = await (await (ready ??= load())).run(crops);
  const n = logits.length / 64;
  const classes: number[] = [];
  const conf: number[] = [];
  for (let i = 0; i < 64; i++) {
    const row = Array.from(logits.slice(i * n, (i + 1) * n));
    const max = Math.max(...row);
    const exps = row.map((v) => Math.exp(v - max));
    const sum = exps.reduce((a, b) => a + b, 0);
    const best = exps.indexOf(Math.max(...exps));
    classes.push(best);
    conf.push(exps[best]! / sum);
  }
  return { grid: labelsToGrid(classes), conf };
}
