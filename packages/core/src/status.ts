import { Chess } from 'chess.js';
import { epd } from './epd';

export type GameResult = '1-0' | '0-1' | '1/2-1/2';
export interface GameEnd {
  over: boolean;
  result?: GameResult;
  /** Texto para mostrar: "Jaque mate", "Rey ahogado", "Triple repetición"… */
  reason?: string;
}

/**
 * ¿Terminó la partida? `history` son los FEN de toda la partida (incluida la posición actual), para contar
 * repeticiones: chess.js no las ve cuando se reconstruye el tablero desde un FEN.
 */
export function gameEnd(fen: string, history: string[] = [fen]): GameEnd {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { over: true, result: c.turn() === 'w' ? '0-1' : '1-0', reason: 'Jaque mate' };
  if (c.isStalemate()) return { over: true, result: '1/2-1/2', reason: 'Rey ahogado' };
  if (c.isInsufficientMaterial()) return { over: true, result: '1/2-1/2', reason: 'Material insuficiente' };
  if (c.isDrawByFiftyMoves()) return { over: true, result: '1/2-1/2', reason: 'Regla de las 50 jugadas' };
  const key = epd(fen);
  if (history.filter((f) => epd(f) === key).length >= 3) return { over: true, result: '1/2-1/2', reason: 'Triple repetición' };
  return { over: false };
}
