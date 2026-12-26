import { Chess } from 'chess.js';
import type { Color, GameReview, MoveClass, MoveReview, ParsedGame, PositionAnalysis } from './types';
import type { GameResult } from './status';

export type Phase = 'opening' | 'middlegame' | 'endgame';
export const PHASES: Phase[] = ['opening', 'middlegame', 'endgame'];
export const PHASE_LABEL: Record<Phase, string> = { opening: 'Apertura', middlegame: 'Medio juego', endgame: 'Final' };

const VALUE: Record<string, number> = { q: 9, r: 5, b: 3, n: 3 };

/** Fase de la partida según el material que queda y el número de jugada. */
export function phaseOf(fen: string): Phase {
  const [placement = '', , , , , full = '1'] = fen.split(' ');
  let material = 0;
  for (const ch of placement) material += VALUE[ch.toLowerCase()] ?? 0; // peones y reyes no cuentan
  if (material <= 26) return 'endgame'; // en la posición inicial hay 62
  return Number(full) <= 10 ? 'opening' : 'middlegame';
}

export type ErrorTag = 'material' | 'mate' | 'ventaja';
export const TAG_LABEL: Record<ErrorTag, string> = {
  material: 'Dejó material',
  mate: 'No vio un mate',
  ventaja: 'Ventaja desperdiciada',
};

/** `fenAfter`: posición tras la jugada `m` (el rival está por mover). */
export function tagsFor(m: MoveReview, fenAfter: string, before: PositionAnalysis, after: PositionAnalysis): ErrorTag[] {
  const tags: ErrorTag[] = [];
  const top = before.lines[0];
  if (top?.score.mate && top.score.mate > 0 && m.uci !== top.pv[0]) tags.push('mate');
  const reply = after.lines[0]?.pv[0];
  if (reply && m.winLoss >= 15) {
    try {
      const r = new Chess(fenAfter).move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] });
      if (r.captured) tags.push('material');
    } catch { /* la jugada del motor no aplica: sin etiqueta */ }
  }
  if (m.winBefore >= 70 && m.winAfter < 50) tags.push('ventaja');
  return tags;
}

export interface PhaseStat {
  phase: Phase;
  moves: number;
  accuracy: number | null;
  acpl: number | null;
  errors: number; // errores + graves
}

export interface CriticalMove {
  move: MoveReview;
  phase: Phase;
  tags: ErrorTag[];
}

export type AdviceModule = 'openings' | 'tactics' | 'endgames' | 'analyze';
export interface Advice { module: AdviceModule; text: string }

export interface CheckupReport {
  outcome: 'win' | 'loss' | 'draw';
  accuracy: number | null;
  acpl: number | null;
  counts: Record<MoveClass, number>;
  /** Jugadas propias con ayuda (pista / mejor jugada): no cuentan para la precisión. */
  assisted: number;
  scored: number;
  byPhase: PhaseStat[];
  critical: CriticalMove[];
  advice: Advice[];
  levelHint: 'up' | 'down' | 'same';
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function outcomeFor(color: Color, result: GameResult): 'win' | 'loss' | 'draw' {
  if (result === '1/2-1/2') return 'draw';
  return (result === '1-0') === (color === 'w') ? 'win' : 'loss';
}

export interface CheckupInput {
  game: ParsedGame;
  review: GameReview;
  /** Un análisis por posición (n+1), el mismo que se usó para la revisión. */
  analyses: PositionAnalysis[];
  userColor: Color;
  result: GameResult;
  /** Semijugadas (ply) en las que el usuario usó ayuda. */
  assistedPlies?: number[];
}

export function buildCheckupReport(input: CheckupInput): CheckupReport {
  const { review, analyses, userColor, result } = input;
  const assisted = new Set(input.assistedPlies ?? []);
  const own = review.moves.filter((m) => m.color === userColor);
  const scored = own.filter((m) => !assisted.has(m.ply));

  const counts: Record<MoveClass, number> = { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
  scored.forEach((m) => counts[m.cls]++);

  const phaseOfMove = (m: MoveReview) => phaseOf(input.game.moves[m.ply - 1]!.fenBefore);
  const byPhase: PhaseStat[] = PHASES.map((phase) => {
    const ms = scored.filter((m) => phaseOfMove(m) === phase);
    return {
      phase,
      moves: ms.length,
      accuracy: mean(ms.map((m) => m.accuracy)),
      acpl: mean(ms.map((m) => m.cpLoss)),
      errors: ms.filter((m) => m.cls === 'mistake' || m.cls === 'blunder').length,
    };
  });

  const tagsOf = (m: MoveReview) => tagsFor(m, input.game.moves[m.ply - 1]!.fenAfter, analyses[m.ply - 1]!, analyses[m.ply]!);
  const critical: CriticalMove[] = scored
    .filter((m) => m.cls === 'mistake' || m.cls === 'blunder')
    .sort((a, b) => b.winLoss - a.winLoss)
    .slice(0, 4)
    .map((m) => ({ move: m, phase: phaseOfMove(m), tags: tagsOf(m) }));

  // Las etiquetas se cuentan sobre todas las jugadas con error, no sólo las 4 mostradas.
  const allTags = scored
    .filter((m) => m.cls === 'mistake' || m.cls === 'blunder' || m.winLoss >= 15)
    .flatMap(tagsOf);
  const tagCount = (t: ErrorTag) => allTags.filter((x) => x === t).length;

  const accuracy = mean(scored.map((m) => m.accuracy));
  const outcome = outcomeFor(userColor, result);
  const weak = (p: Phase) => {
    const s = byPhase.find((x) => x.phase === p)!;
    return s.moves >= 3 && ((s.accuracy ?? 100) < 75 || s.errors >= 2);
  };

  const advice: Advice[] = [];
  if (weak('opening')) advice.push({ module: 'openings', text: 'Perdiste terreno en la apertura. Repasá tu repertorio y las trampas de las líneas que jugás.' });
  if (tagCount('material') + tagCount('mate') >= 2 || counts.blunder >= 2) {
    advice.push({ module: 'tactics', text: 'Hubo errores tácticos (piezas colgadas o mates no vistos). Entrená puzzles de piezas colgadas, horquillas y mates en 1-2.' });
  }
  if (weak('endgame')) advice.push({ module: 'endgames', text: 'Los finales te costaron puntos. Practicá los finales fundamentales (rey y peón, torre).' });
  if (tagCount('ventaja') >= 1) advice.push({ module: 'analyze', text: 'Tuviste ventaja y la soltaste. Revisá esa jugada en el análisis para ver qué te convenía.' });
  if (advice.length === 0) {
    advice.push({ module: 'analyze', text: outcome === 'loss' ? 'No hay un patrón claro de errores: revisá la partida para ver dónde se decidió.' : 'Partida sólida, sin debilidades claras. Probá un nivel más alto.' });
  }

  let levelHint: CheckupReport['levelHint'] = 'same';
  if (accuracy !== null) {
    if (outcome === 'win' && accuracy >= 80) levelHint = 'up';
    else if (outcome === 'loss' && accuracy < 60) levelHint = 'down';
  }

  return { outcome, accuracy, acpl: mean(scored.map((m) => m.cpLoss)), counts, assisted: own.length - scored.length, scored: scored.length, byPhase, critical, advice, levelHint };
}
