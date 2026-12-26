import type { Score } from './types';

/** Tope de centipeones para que un mate o una ventaja enorme no distorsione el ACPL. */
export const CP_CAP = 1000;

export function scoreToCp(s: Score): number {
  if (s.mate !== undefined && s.mate !== 0) {
    // Mate más cercano => valor más extremo; siempre fuera del rango útil.
    return Math.sign(s.mate) * (10000 - Math.min(Math.abs(s.mate), 99) * 10);
  }
  return s.cp ?? 0;
}

export function clampCp(cp: number): number {
  return Math.max(-CP_CAP, Math.min(CP_CAP, cp));
}

/** Probabilidad de ganar (0–100) para el lado al que pertenece `cp`. Modelo logístico de Lichess. */
export function winPercent(cp: number): number {
  const c = Math.max(-CP_CAP * 10, Math.min(CP_CAP * 10, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

/** Precisión de una jugada (0–100) según la caída de % de victoria. */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  const loss = Math.max(0, winBefore - winAfter);
  const a = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.max(0, Math.min(100, a));
}
