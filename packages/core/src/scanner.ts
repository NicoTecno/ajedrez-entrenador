import { Chess, type Square } from 'chess.js';
import type { Color } from './types';

/**
 * Escáner de tablero (imagen → FEN). Acá vive todo lo determinista y testeable: geometría (perspectiva, recorte
 * de casillas, idéntico al de `apps/scanner/synth.py`) y manejo de la posición. La red neuronal corre en la app web.
 */

/** Orden de las clases del modelo: vacía + 12 piezas (FEN). Igual que `LABELS` en synth.py. */
export const SQUARE_LABELS = '.PNBRQKpnbrqk';
export const CROP = 32;
export const MARGIN = 0.12;

/** 64 etiquetas, fila 0 = lo que se ve arriba. En orientación canónica, la fila 0 es la octava fila. */
export type Grid = string[];

export function gridToPlacement(grid: Grid): string {
  const rows: string[] = [];
  for (let r = 0; r < 8; r++) {
    let row = '';
    let empty = 0;
    for (let c = 0; c < 8; c++) {
      const p = grid[r * 8 + c]!;
      if (p === '.') { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += p;
    }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}

export function placementToGrid(placement: string): Grid {
  const grid: Grid = [];
  for (const row of placement.split('/')) {
    for (const ch of row) {
      if (/[1-8]/.test(ch)) for (let i = 0; i < Number(ch); i++) grid.push('.');
      else grid.push(ch);
    }
  }
  if (grid.length !== 64) throw new Error('Posición inválida');
  return grid;
}

/** Gira el tablero 180° (cuando la foto estaba tomada desde el lado de las negras). */
export function rotateGrid(grid: Grid): Grid {
  return [...grid].reverse();
}

const isWhite = (p: string) => p !== '.' && p === p.toUpperCase();

/** Qué color está abajo en la imagen, según dónde están sus piezas (el lado con más material abajo). Orientación canónica = 'w'. */
export function guessBottom(grid: Grid): Color {
  const W: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 4 };
  let score = 0; // >0: las blancas están abajo
  grid.forEach((p, i) => {
    if (p === '.') return;
    const row = Math.floor(i / 8);
    const w = W[p.toLowerCase()] ?? 1;
    const lower = row - 3.5; // + = abajo
    score += (isWhite(p) ? 1 : -1) * lower * w;
  });
  return score >= 0 ? 'w' : 'b';
}

/** Derechos de enroque plausibles: rey y torre en su casilla inicial (orientación canónica). */
export function guessCastling(grid: Grid): string {
  const at = (sq: string) => grid[(8 - Number(sq[1])) * 8 + (sq.charCodeAt(0) - 97)];
  let s = '';
  if (at('e1') === 'K' && at('h1') === 'R') s += 'K';
  if (at('e1') === 'K' && at('a1') === 'R') s += 'Q';
  if (at('e8') === 'k' && at('h8') === 'r') s += 'k';
  if (at('e8') === 'k' && at('a8') === 'r') s += 'q';
  return s || '-';
}

export function buildFen(grid: Grid, turn: Color, castling?: string): string {
  return `${gridToPlacement(grid)} ${turn} ${castling ?? guessCastling(grid)} - 0 1`;
}

export interface PositionIssue { level: 'error' | 'warning'; text: string }

/** Revisa que la posición sea jugable: reyes, peones en filas imposibles, rey rival en jaque, etc. */
export function checkPosition(fen: string): PositionIssue[] {
  const issues: PositionIssue[] = [];
  let grid: Grid;
  try { grid = placementToGrid(fen.split(' ')[0]!); } catch { return [{ level: 'error', text: 'La posición no tiene 64 casillas.' }]; }
  const count = (p: string) => grid.filter((x) => x === p).length;
  for (const [k, name] of [['K', 'blanco'], ['k', 'negro']] as const) {
    const n = count(k);
    if (n === 0) issues.push({ level: 'error', text: `Falta el rey ${name}.` });
    else if (n > 1) issues.push({ level: 'error', text: `Hay ${n} reyes ${name}s.` });
  }
  grid.forEach((p, i) => {
    if ((p === 'P' || p === 'p') && (i < 8 || i >= 56)) issues.push({ level: 'error', text: 'Hay un peón en la primera u octava fila.' });
  });
  for (const [side, upper] of [['blancas', true], ['negras', false]] as const) {
    const pieces = grid.filter((p) => p !== '.' && isWhite(p) === upper);
    if (pieces.length > 16) issues.push({ level: 'warning', text: `Las ${side} tienen ${pieces.length} piezas (máximo 16).` });
    const pawns = pieces.filter((p) => p.toLowerCase() === 'p').length;
    if (pawns > 8) issues.push({ level: 'warning', text: `Las ${side} tienen ${pawns} peones (máximo 8).` });
  }
  if (issues.some((i) => i.level === 'error')) return issues;
  try {
    const chess = new Chess(fen);
    const turn = chess.turn();
    const other: Color = turn === 'w' ? 'b' : 'w';
    const kingSq = grid.findIndex((p) => p === (other === 'w' ? 'K' : 'k'));
    const sq = (String.fromCharCode(97 + (kingSq % 8)) + (8 - Math.floor(kingSq / 8))) as Square;
    if (chess.isAttacked(sq, turn)) issues.push({ level: 'error', text: `Está en jaque el rey de las ${other === 'w' ? 'blancas' : 'negras'} y mueven las ${turn === 'w' ? 'blancas' : 'negras'}: cambiá de quién es el turno.` });
  } catch (e) {
    issues.push({ level: 'error', text: e instanceof Error ? e.message : 'Posición inválida.' });
  }
  return issues;
}

/** Si un solo rey está en jaque, le toca mover a ese bando; si no, blancas. */
export function guessTurn(grid: Grid): Color {
  const probe = (turn: Color) => {
    try {
      const chess = new Chess(`${gridToPlacement(grid)} ${turn} - - 0 1`);
      return chess.inCheck();
    } catch { return false; }
  };
  const w = probe('w');
  const b = probe('b');
  if (b && !w) return 'b';
  return 'w';
}

/* ------------------------------ geometría de la imagen ------------------------------ */

export type Pt = [number, number];
/** Esquinas en orden: arriba-izquierda, arriba-derecha, abajo-derecha, abajo-izquierda (como se ven en la imagen). */
export type Quad = [Pt, Pt, Pt, Pt];

/** Resuelve el sistema lineal A·x = b (eliminación gaussiana con pivoteo parcial). */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r]![i]!) > Math.abs(M[p]![i]!)) p = r;
    [M[i], M[p]] = [M[p]!, M[i]!];
    const d = M[i]![i]!;
    if (Math.abs(d) < 1e-12) throw new Error('Esquinas degeneradas');
    for (let r = i + 1; r < n; r++) {
      const f = M[r]![i]! / d;
      for (let c = i; c <= n; c++) M[r]![c]! -= f * M[i]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i]![n]!;
    for (let c = i + 1; c < n; c++) s -= M[i]![c]! * x[c]!;
    x[i] = s / M[i]![i]!;
  }
  return x;
}

/** Coeficientes (a..h) del mapa perspectiva: punto de salida (u,v) → punto de la imagen (x,y). El cuadrado [0,N]² se lleva a `quad`. */
export function perspectiveCoeffs(quad: Quad, N: number): number[] {
  const dst: Quad = [[0, 0], [N, 0], [N, N], [0, N]];
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i]!;
    const [u, v] = quad[i]!;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  return solve(A, b);
}

/** Lado medio estimado de una casilla en la imagen original (px), según las esquinas. */
export function squareSizeOf(quad: Quad): number {
  const d = (a: Pt, c: Pt) => Math.hypot(a[0] - c[0], a[1] - c[1]);
  return (d(quad[0], quad[1]) + d(quad[1], quad[2]) + d(quad[2], quad[3]) + d(quad[3], quad[0])) / 32;
}

export interface Gray { data: Float32Array | Uint8Array; width: number; height: number }

/** RGBA → gris con los mismos coeficientes que PIL ("L"). */
export function rgbaToGray(rgba: ArrayLike<number>, width: number, height: number): Gray {
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) {
    out[i] = (rgba[i * 4]! * 19595 + rgba[i * 4 + 1]! * 38470 + rgba[i * 4 + 2]! * 7471 + 0x8000) >> 16;
  }
  return { data: out, width, height };
}

/** Reduce a la mitad promediando 2×2 (para no tener aliasing al deformar imágenes enormes). */
export function halve(g: Gray): Gray {
  const w = g.width >> 1;
  const h = g.height >> 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 2 * y * g.width + 2 * x;
      out[y * w + x] = (g.data[i]! + g.data[i + 1]! + g.data[i + g.width]! + g.data[i + g.width + 1]! + 2) >> 2;
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Endereza el tablero: devuelve una imagen gris de (8S)×(8S) donde cada casilla mide S px.
 * `S` se elige cerca de la resolución nativa (entre 16 y 96) para no perder detalle ni inventarlo.
 */
export function rectifyBoard(src: Gray, quad: Quad): { board: Uint8Array; S: number } {
  let g = src;
  let q = quad.map(([x, y]) => [x, y] as Pt) as Quad;
  while (squareSizeOf(q) > 144) {
    g = halve(g);
    q = q.map(([x, y]) => [x / 2, y / 2] as Pt) as Quad;
  }
  const S = Math.max(16, Math.min(96, Math.round(squareSizeOf(q))));
  const N = 8 * S;
  const [a, b, c, d, e, f, gg, hh] = perspectiveCoeffs(q, N) as [number, number, number, number, number, number, number, number];
  const out = new Uint8Array(N * N);
  const W = g.width;
  const H = g.height;
  for (let v = 0; v < N; v++) {
    for (let u = 0; u < N; u++) {
      const x0 = u + 0.5;
      const y0 = v + 0.5;
      const den = gg * x0 + hh * y0 + 1;
      const sx = (a * x0 + b * y0 + c) / den - 0.5;
      const sy = (d * x0 + e * y0 + f) / den - 0.5;
      const ix = Math.floor(sx);
      const iy = Math.floor(sy);
      const fx = sx - ix;
      const fy = sy - iy;
      const px = (X: number, Y: number) => g.data[Math.max(0, Math.min(H - 1, Y)) * W + Math.max(0, Math.min(W - 1, X))]!;
      const top = px(ix, iy) * (1 - fx) + px(ix + 1, iy) * fx;
      const bot = px(ix, iy + 1) * (1 - fx) + px(ix + 1, iy + 1) * fx;
      out[v * N + u] = Math.round(top * (1 - fy) + bot * fy);
    }
  }
  return { board: out, S };
}

/** Pesos del filtro triangular de PIL (BILINEAR) para un eje: igual que `ImagingResample`. */
function axisWeights(start: number, length: number, outSize: number, inSize: number) {
  const scale = length / outSize;
  const filterScale = Math.max(scale, 1);
  const support = filterScale;
  const res: Array<{ min: number; w: number[] }> = [];
  for (let o = 0; o < outSize; o++) {
    const center = start + (o + 0.5) * scale;
    const min = Math.floor(center - support + 0.5);
    const max = Math.floor(center + support + 0.5);
    const w: number[] = [];
    let sum = 0;
    for (let j = min; j < max; j++) {
      const x = (j - center + 0.5) / filterScale;
      const wt = Math.max(0, 1 - Math.abs(x));
      w.push(wt);
      sum += wt;
    }
    res.push({ min, w: w.map((v) => v / (sum || 1)) });
  }
  void inSize;
  return res;
}

const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** Recorta la caja (x0,y0,bw,bh) de `img` a `CROP`×`CROP` con filtro triangular; fuera de la imagen se repite el borde. */
function resizeBox(img: Uint8Array, W: number, H: number, x0: number, y0: number, bw: number, bh: number): Uint8Array {
  const wx = axisWeights(x0, bw, CROP, W);
  const wy = axisWeights(y0, bh, CROP, H);
  // pasada horizontal solo sobre las filas necesarias
  const rowMin = wy[0]!.min;
  const rowMax = wy[CROP - 1]!.min + wy[CROP - 1]!.w.length;
  const rows = rowMax - rowMin;
  const tmp = new Uint8Array(rows * CROP);
  for (let r = 0; r < rows; r++) {
    const yy = Math.max(0, Math.min(H - 1, rowMin + r));
    for (let o = 0; o < CROP; o++) {
      const { min, w } = wx[o]!;
      let s = 0;
      for (let k = 0; k < w.length; k++) s += w[k]! * img[yy * W + Math.max(0, Math.min(W - 1, min + k))]!;
      tmp[r * CROP + o] = clamp8(s);
    }
  }
  const out = new Uint8Array(CROP * CROP);
  for (let o = 0; o < CROP; o++) {
    const { min, w } = wy[o]!;
    for (let x = 0; x < CROP; x++) {
      let s = 0;
      for (let k = 0; k < w.length; k++) s += w[k]! * tmp[(min + k - rowMin) * CROP + x]!;
      out[o * CROP + x] = clamp8(s);
    }
  }
  return out;
}

/** Las 64 casillas (fila 0 = arriba) como (64·32·32) bytes en gris, con el recorte con margen que ve el modelo. */
export function cropSquares(board: Uint8Array, S: number): Uint8Array {
  const N = 8 * S;
  const m = MARGIN * S;
  const out = new Uint8Array(64 * CROP * CROP);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      out.set(resizeBox(board, N, N, c * S - m, r * S - m, S + 2 * m, S + 2 * m), (r * 8 + c) * CROP * CROP);
    }
  }
  return out;
}

/** Índices de clase (0..12, por `SQUARE_LABELS`) → cuadrícula. */
export function labelsToGrid(classes: ArrayLike<number>): Grid {
  return Array.from({ length: 64 }, (_, i) => SQUARE_LABELS[classes[i]!]!);
}
