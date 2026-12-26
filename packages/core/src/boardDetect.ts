import type { Gray, Quad } from './scanner';

/**
 * Detección automática del tablero en capturas y diagramas (tableros rectos, sin perspectiva).
 * Busca la ventana de 8×8 casillas donde el promedio de gris alterna con más contraste entre casillas
 * claras y oscuras. Las piezas ensucian el promedio pero no lo anulan. Para fotos con perspectiva se
 * devuelve `null` o un puntaje bajo, y la app deja que el usuario marque las 4 esquinas.
 */

/** Reduce por bloques promediando; deja el lado mayor ≤ `maxSide`. */
function shrink(g: Gray, maxSide: number): { g: Gray; k: number } {
  const k = Math.max(1, Math.ceil(Math.max(g.width, g.height) / maxSide));
  if (k === 1) return { g, k };
  const w = Math.floor(g.width / k);
  const h = Math.floor(g.height / k);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) s += g.data[(y * k + dy) * g.width + x * k + dx]!;
      out[y * w + x] = Math.round(s / (k * k));
    }
  }
  return { g: { data: out, width: w, height: h }, k };
}

/** Imagen integral (w+1)×(h+1). */
function integral(g: Gray): Float64Array {
  const W = g.width + 1;
  const I = new Float64Array(W * (g.height + 1));
  for (let y = 1; y <= g.height; y++) {
    let row = 0;
    for (let x = 1; x <= g.width; x++) {
      row += g.data[(y - 1) * g.width + x - 1]!;
      I[y * W + x] = I[(y - 1) * W + x]! + row;
    }
  }
  return I;
}

/** Contraste medio claro/oscuro de una ventana de 8×8 casillas de lado `s` con esquina (x0,y0). */
function altContrast(I: Float64Array, W1: number, x0: number, y0: number, s: number): number {
  let sum = 0;
  const area = s * s;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const xa = x0 + c * s, ya = y0 + r * s;
      const m = (I[(ya + s) * W1 + xa + s]! - I[ya * W1 + xa + s]! - I[(ya + s) * W1 + xa]! + I[ya * W1 + xa]!) / area;
      sum += (r + c) % 2 === 0 ? m : -m;
    }
  }
  return Math.abs(sum) / 64;
}

export interface Detection { quad: Quad; /** Contraste medio entre casillas claras y oscuras (0–255). Menos de ~8: no es confiable. */ score: number }

export function detectBoard(src: Gray): Detection | null {
  // 1) búsqueda gruesa en una imagen chica
  const coarse = shrink(src, 200);
  const cw = coarse.g.width, ch = coarse.g.height;
  const Ic = integral(coarse.g);
  const Wc = cw + 1;
  let best = { score: 0, x: 0, y: 0, s: 0 };
  for (let s = 5; s * 8 <= Math.min(cw, ch); s++) {
    for (let y = 0; y + 8 * s <= ch; y++) {
      for (let x = 0; x + 8 * s <= cw; x++) {
        const sc = altContrast(Ic, Wc, x, y, s);
        if (sc > best.score) best = { score: sc, x, y, s };
      }
    }
  }
  if (best.s === 0) return null;

  // 2) refinamiento en una imagen más grande (≤ 800 px), cerca del hallazgo grueso
  const fine = shrink(src, 800);
  const ratio = (coarse.k * 1) / fine.k; // pixeles finos por pixel grueso
  const If = integral(fine.g);
  const Wf = fine.g.width + 1;
  const r = Math.ceil(ratio);
  const cx = Math.round(best.x * ratio), cy = Math.round(best.y * ratio), cs = Math.round(best.s * ratio);
  let ref = { score: -1, x: cx, y: cy, s: cs };
  for (let s = Math.max(5, cs - r); s <= cs + r; s++) {
    if (8 * s > Math.min(fine.g.width, fine.g.height)) break;
    for (let y = Math.max(0, cy - 2 * r); y <= cy + 2 * r; y++) {
      for (let x = Math.max(0, cx - 2 * r); x <= cx + 2 * r; x++) {
        if (x + 8 * s > fine.g.width || y + 8 * s > fine.g.height) continue;
        const sc = altContrast(If, Wf, x, y, s);
        if (sc > ref.score) ref = { score: sc, x, y, s };
      }
    }
  }
  const k = fine.k;
  const x0 = ref.x * k, y0 = ref.y * k, side = 8 * ref.s * k;
  return {
    score: ref.score,
    quad: [[x0, y0], [x0 + side, y0], [x0 + side, y0 + side], [x0, y0 + side]],
  };
}
