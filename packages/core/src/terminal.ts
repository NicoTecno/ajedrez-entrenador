import { Chess } from 'chess.js';
import type { PositionAnalysis } from './types';

/** Para posiciones sin jugadas legales el motor no devuelve evaluación: la construimos nosotros. */
export function terminalAnalysis(fen: string): PositionAnalysis | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) {
    // El lado que mueve está mateado.
    return { fen, depth: 99, lines: [{ multipv: 1, depth: 99, score: { cp: -10000 }, pv: [] }] };
  }
  if (c.isDraw() || c.isStalemate()) {
    return { fen, depth: 99, lines: [{ multipv: 1, depth: 99, score: { cp: 0 }, pv: [] }] };
  }
  return null;
}
