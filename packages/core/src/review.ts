import { Chess } from 'chess.js';
import { clampCp, moveAccuracy, scoreToCp, winPercent } from './eval';
import type { Color, GameReview, MoveClass, MoveReview, ParsedGame, PositionAnalysis, SideSummary } from './types';

/** Umbrales sobre la caída de % de victoria del jugador que movió. */
export const CLASS_THRESHOLDS = { excellent: 2, good: 5, inaccuracy: 10, mistake: 20 } as const;

export function classify(winLoss: number, isBest: boolean): MoveClass {
  if (isBest || winLoss < 0.5) return 'best';
  if (winLoss < CLASS_THRESHOLDS.excellent) return 'excellent';
  if (winLoss < CLASS_THRESHOLDS.good) return 'good';
  if (winLoss < CLASS_THRESHOLDS.inaccuracy) return 'inaccuracy';
  if (winLoss < CLASS_THRESHOLDS.mistake) return 'mistake';
  return 'blunder';
}

const emptyCounts = (): Record<MoveClass, number> => ({
  best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0,
});

/** Evaluación de la mejor línea convertida a perspectiva de BLANCAS. */
export function whiteCp(a: PositionAnalysis): number {
  const top = a.lines[0];
  if (!top) return 0;
  const cp = scoreToCp(top.score);
  const stm = a.fen.split(' ')[1] === 'b' ? -1 : 1;
  return cp * stm;
}

function uciToSan(fen: string, uci: string | undefined): string | undefined {
  if (!uci) return undefined;
  try {
    const c = new Chess(fen);
    return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return undefined;
  }
}

/**
 * `analyses[i]` es el análisis de la posición ANTES de la jugada i+1,
 * y `analyses[n]` la posición final. Debe haber n+1 análisis.
 */
export function reviewGame(game: ParsedGame, analyses: PositionAnalysis[]): GameReview {
  if (analyses.length !== game.moves.length + 1) {
    throw new Error(`Se esperaban ${game.moves.length + 1} análisis y llegaron ${analyses.length}`);
  }
  const moves: MoveReview[] = game.moves.map((m, i) => {
    const before = analyses[i]!;
    const after = analyses[i + 1]!;
    const sign = m.color === 'w' ? 1 : -1;
    const evalBefore = whiteCp(before);
    const evalAfter = whiteCp(after);
    const winBefore = winPercent(sign * evalBefore);
    const winAfter = winPercent(sign * evalAfter);
    const cpLoss = Math.max(0, clampCp(sign * evalBefore) - clampCp(sign * evalAfter));
    const winLoss = Math.max(0, winBefore - winAfter);
    const bestUci = before.lines[0]?.pv[0];
    return {
      ply: m.ply,
      color: m.color,
      san: m.san,
      uci: m.uci,
      bestUci,
      bestSan: uciToSan(m.fenBefore, bestUci),
      evalBeforeCp: evalBefore,
      evalAfterCp: evalAfter,
      winBefore,
      winAfter,
      cpLoss,
      winLoss,
      accuracy: moveAccuracy(winBefore, winAfter),
      cls: classify(winLoss, bestUci === m.uci),
    };
  });
  return { moves, white: summarize(moves, 'w'), black: summarize(moves, 'b') };
}

function summarize(moves: MoveReview[], color: Color): SideSummary {
  const own = moves.filter((m) => m.color === color);
  const counts = emptyCounts();
  own.forEach((m) => counts[m.cls]++);
  const n = own.length || 1;
  return {
    acpl: own.reduce((s, m) => s + m.cpLoss, 0) / n,
    accuracy: own.reduce((s, m) => s + m.accuracy, 0) / n,
    counts,
  };
}
