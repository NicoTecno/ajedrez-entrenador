import { describe, expect, it } from 'vitest';
import { parsePgn, reviewGame, winPercent, scoreToCp, classify } from './index';
import type { PositionAnalysis } from './types';

const an = (fen: string, cp: number, pv: string[] = []): PositionAnalysis => ({
  fen, depth: 10, lines: [{ multipv: 1, depth: 10, score: { cp }, pv }],
});

describe('winPercent', () => {
  it('es 50 con evaluación 0 y simétrica', () => {
    expect(winPercent(0)).toBeCloseTo(50, 5);
    expect(winPercent(300) + winPercent(-300)).toBeCloseTo(100, 5);
  });
  it('+100cp ronda 59%', () => expect(winPercent(100)).toBeGreaterThan(58));
});

describe('scoreToCp', () => {
  it('mate es enorme y con signo', () => {
    expect(scoreToCp({ mate: 3 })).toBeGreaterThan(9000);
    expect(scoreToCp({ mate: -1 })).toBeLessThan(-9000);
  });
});

describe('classify', () => {
  it('escala por caída de win%', () => {
    expect(classify(0, true)).toBe('best');
    expect(classify(3, false)).toBe('good');
    expect(classify(7, false)).toBe('inaccuracy');
    expect(classify(15, false)).toBe('mistake');
    expect(classify(40, false)).toBe('blunder');
  });
});

describe('parsePgn + reviewGame', () => {
  it('detecta un blunder de blancas', () => {
    const g = parsePgn('1. e4 e5 2. Qh5 Nc6 3. Qxf7+');
    expect(g.moves).toHaveLength(5);
    expect(g.moves[0]!.uci).toBe('e2e4');
    // Análisis ficticios: la 2.Qh5 pierde mucho respecto a lo que se evaluaba.
    const fens = [g.startFen, ...g.moves.map((m) => m.fenAfter)];
    const evals = [20, 25, 20, -400, -380, -380]; // perspectiva de blancas
    const analyses = fens.map((f, i) => an(f, evals[i]! * (f.split(' ')[1] === 'b' ? -1 : 1), []));
    const r = reviewGame(g, analyses);
    expect(r.moves).toHaveLength(5);
    expect(r.moves[2]!.cls).toBe('blunder'); // 2.Qh5 -> pasa de +20 a -400
    expect(r.white.acpl).toBeGreaterThan(r.black.acpl);
  });
  it('falla si faltan análisis', () => {
    const g = parsePgn('1. e4 e5');
    expect(() => reviewGame(g, [])).toThrow();
  });
});

import { terminalAnalysis } from './index';
describe('terminalAnalysis', () => {
  it('mate y tablas', () => {
    const mate = terminalAnalysis('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
    expect(mate?.lines[0]!.score.cp).toBe(-10000);
    expect(terminalAnalysis('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBeNull();
  });
});

import {
  buildRepertoire, drillCards, starterLines, reviewCard, buildSession, repStats, epd, dueLabel, formatPath,
  type LineDef,
} from './index';

describe('repertorio inicial', () => {
  for (const side of ['w', 'b'] as const) {
    it(`construye sin errores (${side})`, () => {
      const rep = buildRepertoire(`r-${side}`, 'test', side, starterLines(side));
      expect(rep.issues).toEqual([]);
      const cards = drillCards(rep);
      expect(cards.length).toBeGreaterThan(25);
      // Toda tarjeta tiene al menos una respuesta y es turno del usuario.
      for (const c of cards) {
        expect(c.answers.length).toBeGreaterThan(0);
        expect(c.fen.split(' ')[1]).toBe(side);
      }
    });
  }
  it('marca trampas y las refutaciones', () => {
    const rep = buildRepertoire('r-w', 'w', 'w', starterLines('w'));
    const cards = drillCards(rep);
    expect(cards.some((c) => c.flags.includes('trap'))).toBe(true);
    expect(cards.some((c) => c.answers.some((a) => a.kind === 'refutation'))).toBe(true);
  });
});

describe('buildRepertoire', () => {
  it('detecta jugadas ilegales sin romper el resto', () => {
    const bad: LineDef = { id: 'x', name: 'Mala', side: 'w', moves: 'e4 e5 Qh8' };
    const rep = buildRepertoire('r', 'r', 'w', [bad]);
    expect(rep.issues[0]).toMatch(/ilegal/);
    expect(drillCards(rep).length).toBeGreaterThan(0);
  });
  it('une transposiciones en un solo nodo', () => {
    const a: LineDef = { id: 'a', name: 'A', side: 'w', moves: 'd4 d5 c4 e6 Nc3' };
    const b: LineDef = { id: 'b', name: 'B', side: 'w', moves: 'c4 e6 d4 d5 Nc3' };
    const rep = buildRepertoire('r', 'r', 'w', [a, b]);
    const fenAfter = epd('rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR b KQkq - 1 3');
    expect(rep.nodes[fenAfter]).toBeDefined();
  });
  it('formatea el camino', () => expect(formatPath(['e4', 'e5', 'Nf3'])).toBe('1. e4 e5 2. Nf3'));
});

describe('FSRS y sesión', () => {
  const NOW = Date.UTC(2026, 0, 1, 12);
  it('Good programa a futuro y Again vuelve pronto con una caída', () => {
    const good = reviewCard(undefined, 'good', NOW);
    expect(good.due).toBeGreaterThan(NOW);
    expect(dueLabel(good, NOW)).toMatch(/^en /);
    // Tras graduar la tarjeta (segunda respuesta correcta), fallar cuenta como caída y vuelve pronto.
    const grad = reviewCard(good, 'good', good.due);
    const later = grad.due + 3600_000;
    const again = reviewCard(grad, 'again', later);
    expect(grad.due - good.due).toBeGreaterThan(86400000 / 2);
    expect(again.lapses).toBe(1);
    expect(again.due - later).toBeLessThan(86400000);
  });
  it('sesión: nuevas limitadas y vencidas primero', () => {
    const rep = buildRepertoire('r', 'r', 'w', starterLines('w'));
    const cards = drillCards(rep);
    const states = { [cards[0]!.id]: reviewCard(undefined, 'good', NOW - 5 * 86400000) };
    const plan = buildSession(cards, states, NOW + 30 * 86400000, { newLimit: 5 });
    expect(plan.due.map((c) => c.id)).toEqual([cards[0]!.id]);
    expect(plan.fresh).toHaveLength(5);
    expect(plan.fresh.every((c) => !states[c.id])).toBe(true);
    const st = repStats(cards, states, NOW + 30 * 86400000);
    expect(st.total).toBe(cards.length);
    expect(st.due).toBe(1);
    expect(st.fresh).toBe(cards.length - 1);
  });
});

import {
  startPuzzle, judgeMove, solutionSan, updateRating, pickPuzzle, THEMES, THEME_BY_KEY, AREAS,
  ENDGAMES, judgeEndgameMove, type Puzzle,
} from './index';
import { Chess } from 'chess.js';

describe('puzzles', () => {
  // Negras juegan b6 (planteamiento) y blancas dan mate del pasillo con Ta8#.
  const p: Puzzle = { id: 't1', fen: '6k1/1p3ppp/8/8/8/8/5PPP/R5K1 b - - 0 1', moves: ['b7b6', 'a1a8'], rating: 800, themes: ['mateIn1', 'backRankMate'] };
  it('plantea la posición para el usuario', () => {
    const s = startPuzzle(p);
    expect(s.orientation).toBe('w');
    expect(s.setupSan).toBe('b6');
  });
  it('acepta la solución y la resuelve', () => {
    const s = startPuzzle(p);
    const v = judgeMove(p, 1, s.fen, 'a1', 'a8');
    expect(v.kind).toBe('correct');
    if (v.kind === 'correct') expect(v.solved).toBe(true);
  });
  it('rechaza otra jugada', () => {
    const s = startPuzzle(p);
    expect(judgeMove(p, 1, s.fen, 'g1', 'f1').kind).toBe('wrong');
  });
  it('acepta cualquier mate alternativo', () => {
    // Dos torres: la solución pide Ta8#, pero Tc8# también da mate.
    const q: Puzzle = { id: 't2', fen: '6k1/1p3ppp/8/8/8/8/5PPP/R1R3K1 b - - 0 1', moves: ['b7b6', 'a1a8'], rating: 800, themes: [] };
    const s = startPuzzle(q);
    const v = judgeMove(q, 1, s.fen, 'c1', 'c8');
    expect(v.kind).toBe('correct');
  });
  it('juega la respuesta automática del rival en puzzles largos', () => {
    const long: Puzzle = { id: 't3', fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', moves: ['g1f3', 'b8c6', 'f1b5', 'a7a6'], rating: 1000, themes: [] };
    const s = startPuzzle(long);
    expect(s.orientation).toBe('b');
    const v = judgeMove(long, 1, s.fen, 'b8', 'c6');
    expect(v.kind).toBe('correct');
    if (v.kind === 'correct') {
      expect(v.solved).toBe(false);
      expect(v.reply?.san).toBe('Bb5'); // respuesta automática del rival
    }
    // La segunda jugada del usuario (a6) ya resuelve el puzzle.
    const s2 = startPuzzle(long);
    const v1 = judgeMove(long, 1, s2.fen, 'b8', 'c6');
    if (v1.kind === 'correct') {
      const v2 = judgeMove(long, 3, v1.reply!.fenAfter, 'a7', 'a6');
      expect(v2.kind === 'correct' && v2.solved).toBe(true);
    }
  });
  it('la solución completa es legal', () => expect(solutionSan(p)).toEqual(['Ra8#']));
  it('catálogo: temas únicos y con área', () => {
    expect(new Set(THEMES.map((t) => t.key)).size).toBe(THEMES.length);
    for (const t of THEMES) expect(AREAS.some((a) => a.key === t.area)).toBe(true);
    expect(THEME_BY_KEY.fork?.label).toBe('Horquilla');
  });
  it('rating sube al resolver y baja al fallar; más al vencer a uno difícil', () => {
    expect(updateRating(1200, 1200, true, 0)).toBeGreaterThan(1200);
    expect(updateRating(1200, 1200, false, 0)).toBeLessThan(1200);
    expect(updateRating(1200, 1800, true, 50) - 1200).toBeGreaterThan(updateRating(1200, 1000, true, 50) - 1200);
  });
  it('elige puzzles cercanos al rating y evita los resueltos', () => {
    const pool: Puzzle[] = [800, 1000, 1200, 1250, 2000].map((r, i) => ({ ...p, id: `p${i}`, rating: r }));
    expect(pickPuzzle(pool, 1200, new Set(), () => 0)?.rating).toBe(1200);
    expect(pickPuzzle(pool, 1200, new Set(['p2']), () => 0)?.rating).toBe(1250);
    expect(pickPuzzle(pool, 1200, new Set(['p0', 'p1', 'p2', 'p3', 'p4']), () => 0)).toBeDefined();
  });
});

describe('finales', () => {
  it('todas las posiciones son válidas y no terminadas', () => {
    expect(ENDGAMES.length).toBeGreaterThanOrEqual(8);
    expect(new Set(ENDGAMES.map((e) => e.id)).size).toBe(ENDGAMES.length);
    for (const e of ENDGAMES) {
      const c = new Chess(e.fen);
      expect(c.isGameOver(), e.id).toBe(false);
      expect(['win', 'draw']).toContain(e.goal);
    }
  });
  it('detecta cuándo se suelta la ventaja', () => {
    expect(judgeEndgameMove('win', 600, 550)).toBe('ok');
    expect(judgeEndgameMove('win', 600, 20)).toBe('slipped');
    expect(judgeEndgameMove('win', 195, 150)).toBe('ok');
    expect(judgeEndgameMove('draw', 0, -100)).toBe('ok');
    expect(judgeEndgameMove('draw', 0, -400)).toBe('slipped');
  });
});

import {
  BOT_LEVELS, botById, botOptions, botGo, shouldBlunder, gameEnd, gameToPgn, phaseOf,
  buildCheckupReport, outcomeFor,
} from './index';

describe('bots', () => {
  it('los niveles están ordenados por fuerza y bien formados', () => {
    const elos = BOT_LEVELS.map((b) => b.elo);
    expect([...elos].sort((a, b) => a - b)).toEqual(elos);
    expect(new Set(BOT_LEVELS.map((b) => b.id)).size).toBe(BOT_LEVELS.length);
    for (const b of BOT_LEVELS) if (b.uciElo) expect(b.uciElo).toBeGreaterThanOrEqual(1320); // límite del motor
  });
  it('configura las opciones UCI según el tipo de nivel', () => {
    expect(botOptions(botById('n1'))).toMatchObject({ UCI_LimitStrength: false, 'Skill Level': 0, MultiPV: 1 });
    expect(botOptions(botById('n5'))).toMatchObject({ UCI_LimitStrength: true, UCI_Elo: 1700 });
    expect(botOptions(botById('n9'))).toMatchObject({ UCI_LimitStrength: false, 'Skill Level': 20 });
    expect(botGo(botById('n2'))).toBe('depth 2 movetime 120');
    expect(botGo(botById('n9'))).toBe('movetime 1200');
  });
  it('sólo los niveles bajos juegan jugadas al azar', () => {
    expect(shouldBlunder(botById('n1'), () => 0.1)).toBe(true);
    expect(shouldBlunder(botById('n1'), () => 0.9)).toBe(false);
    expect(shouldBlunder(botById('n9'), () => 0)).toBe(false);
  });
});

describe('fin de partida', () => {
  it('mate, ahogado y material insuficiente', () => {
    expect(gameEnd('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3')).toMatchObject({ over: true, result: '0-1', reason: 'Jaque mate' });
    expect(gameEnd('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toMatchObject({ over: true, result: '1/2-1/2', reason: 'Rey ahogado' });
    expect(gameEnd('8/8/4k3/8/8/4K3/8/8 w - - 0 1')).toMatchObject({ over: true, reason: 'Material insuficiente' });
    expect(gameEnd('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1').over).toBe(false);
  });
  it('detecta la triple repetición desde el historial de FEN', () => {
    const a = 'r3k3/8/8/8/8/8/8/4K2R w - - 0 1';
    const b = 'r3k3/8/8/8/8/8/8/4K1R1 b - - 1 1';
    expect(gameEnd(a, [a, b, a]).over).toBe(false);
    expect(gameEnd(a, [a, b, a, b, a])).toMatchObject({ over: true, reason: 'Triple repetición' });
  });
});

describe('PGN de salida', () => {
  it('ida y vuelta conserva jugadas y encabezados', () => {
    const g = parsePgn('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6');
    const pgn = gameToPgn(g, { White: 'Yo', Black: 'Bot', Result: '*' });
    const back = parsePgn(pgn);
    expect(back.moves.map((m) => m.san)).toEqual(g.moves.map((m) => m.san));
    expect(back.headers.White).toBe('Yo');
  });
});

describe('informe del chequeo', () => {
  it('fases por material y número de jugada', () => {
    expect(phaseOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe('opening');
    expect(phaseOf('r1bq1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R1BQ1RK1 w - - 0 11')).toBe('middlegame');
    expect(phaseOf('8/5pk1/6p1/8/8/6P1/5PK1/3R4 w - - 0 40')).toBe('endgame');
  });

  // Blancas (el usuario) regalan la dama con 3.Qxe5+?? Nxe5.
  const game = parsePgn('1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5');
  const an = (i: number, cp: number, pv: string): PositionAnalysis => ({
    fen: i === 0 ? game.startFen : game.moves[i - 1]!.fenAfter, depth: 12, lines: [{ multipv: 1, depth: 12, score: { cp }, pv: pv.split(' ') }],
  });
  // cp siempre desde el punto de vista del lado que mueve en esa posición
  const analyses = [an(0, 30, 'e2e4'), an(1, -30, 'e7e5'), an(2, 30, 'd1h5'), an(3, -20, 'b8c6'), an(4, 10, 'g1f3'), an(5, 600, 'c6e5'), an(6, -900, 'h5h4')];
  const review = reviewGame(game, analyses);

  it('detecta el error grave, lo etiqueta y recomienda', () => {
    const r = buildCheckupReport({ game, review, analyses, userColor: 'w', result: '0-1' });
    expect(r.outcome).toBe('loss');
    expect(r.critical[0]!.move.san).toBe('Qxe5+');
    expect(r.critical[0]!.tags).toContain('material');
    expect(r.counts.blunder).toBe(1);
    expect(r.byPhase.find((p) => p.phase === 'opening')!.moves).toBe(3);
    expect(r.advice.length).toBeGreaterThan(0);
  });
  it('las jugadas con ayuda no cuentan para la precisión', () => {
    const solo = buildCheckupReport({ game, review, analyses, userColor: 'w', result: '0-1' });
    const ayudado = buildCheckupReport({ game, review, analyses, userColor: 'w', result: '0-1', assistedPlies: [5] });
    expect(ayudado.assisted).toBe(1);
    expect(ayudado.scored).toBe(solo.scored - 1);
    expect(ayudado.counts.blunder).toBe(0);
    expect(ayudado.accuracy!).toBeGreaterThan(solo.accuracy!);
  });
  it('resultado desde la perspectiva del usuario', () => {
    expect(outcomeFor('w', '1-0')).toBe('win');
    expect(outcomeFor('b', '1-0')).toBe('loss');
    expect(outcomeFor('b', '1/2-1/2')).toBe('draw');
  });
});

import {
  buildFacts, describeEval, looseKey, materialSummary, parseDelta, pvSan, SseDecoder, ThinkFilter, unverifiedMoves,
  joinUrl, chatModels,
} from './index';

describe('coach: hechos del motor', () => {
  const FEN = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';

  it('describe la evaluación desde las blancas, también cuando mueven las negras', () => {
    expect(describeEval({ cp: 30 }, 'w')).toContain('+0.30');
    expect(describeEval({ cp: 30 }, 'b')).toContain('−0.30'); // +30 para las negras = −30 para las blancas
    expect(describeEval({ cp: 10 }, 'w')).toContain('igualada');
    expect(describeEval({ mate: 3 }, 'b')).toBe('mate en 3 a favor de las negras');
    expect(describeEval({ cp: 700 }, 'w')).toContain('decisiva');
  });

  it('resume el material', () => {
    const s = materialSummary('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1');
    expect(s).toContain('negras ganan por 9');
    expect(materialSummary('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toContain('material igual');
  });

  it('convierte una PV a SAN y se corta en la primera jugada ilegal', () => {
    const p = pvSan(FEN, ['a7a6', 'b5a4', 'g1g1', 'g8f6']);
    expect(p.text).toBe('3...a6 4.Ba4');
    expect(p.fens).toHaveLength(3);
  });

  it('arma el bloque de hechos con líneas, apertura, revisión y fragmentos', () => {
    const facts = buildFacts({
      fen: FEN,
      analysis: { fen: FEN, depth: 18, lines: [
        { multipv: 1, depth: 18, score: { cp: 40 }, pv: ['a7a6', 'b5a4', 'g8f6'] },
        { multipv: 2, depth: 18, score: { cp: 25 }, pv: ['g8f6'] },
      ] },
      opening: { eco: 'C60', name: 'Ruy López' },
      lastMove: { ply: 5, san: 'Bb5', color: 'w', fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3' },
      review: { ply: 5, color: 'w', san: 'Bb5', uci: 'f1b5', evalBeforeCp: 30, evalAfterCp: 20, winBefore: 52, winAfter: 51, cpLoss: 10, winLoss: 1, accuracy: 99, cls: 'best' },
      passages: [{ source: 'Libro X', loc: 'cap. 3', text: 'La Ruy López   presiona e5.' }],
    });
    expect(facts.text).toContain('Mueven las negras');
    expect(facts.text).toContain('C60 Ruy López');
    expect(facts.text).toContain('3...a6 4.Ba4 Nf6');
    expect(facts.text).toContain('MEJOR JUGADA según Stockfish: 3...a6');
    expect(facts.text).toContain('2) [alternativa]');
    expect(facts.text).toContain('Última jugada: 3.Bb5');
    expect(facts.text).toContain('la mejor jugada');
    expect(facts.text).toContain('Libro X · cap. 3: «La Ruy López presiona e5.»');
    expect(facts.fens.length).toBeGreaterThanOrEqual(5);
  });

  it('en una posición terminada no pide líneas', () => {
    const mate = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    const f = buildFacts({ fen: mate, analysis: { fen: mate, depth: 0, lines: [] } });
    expect(f.text).toContain('Jaque mate: ganan las negras');
    expect(f.text).not.toContain('Análisis de Stockfish');
  });
});

describe('coach: verificador de jugadas', () => {
  const FEN = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';

  it('acepta jugadas legales y marca las imposibles', () => {
    const bad = unverifiedMoves('Conviene Nf6 o a6; pero Qh7+ y Rxa1 no existen, y Bxc6 sí.', [FEN]);
    expect(bad).toEqual(['Qh7+', 'Rxa1']);
  });

  it('no se queja por desambiguación, jaque ni anotaciones', () => {
    const f = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 2 2'; // ambas ... caballos pueden ir a e7? no: Nge7 vs Nce7
    expect(unverifiedMoves('Nge7 es posible, también Nf6!', [f])).toEqual([]);
    expect(unverifiedMoves('Después de O-O la torre sale.', ['r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 6 5'])).toEqual([]);
  });

  it('revisa jugadas más profundas de las líneas del motor', () => {
    const facts = buildFacts({
      fen: FEN,
      analysis: { fen: FEN, depth: 10, lines: [{ multipv: 1, depth: 10, score: { cp: 30 }, pv: ['a7a6', 'b5a4', 'g8f6', 'e1g1'] }] },
    });
    expect(unverifiedMoves('Tras 4.Ba4 Nf6 5.O-O las blancas enrocan.', facts.fens)).toEqual([]);
  });

  it('ignora casillas sueltas y empujes de peón', () => {
    expect(unverifiedMoves('El peón en e4 controla d5 y f5.', [FEN])).toEqual([]);
  });

  it('looseKey ignora marcas y desambiguación', () => {
    expect(looseKey('Nbd7+')).toBe('Nd7');
    expect(looseKey('Qxf7#')).toBe('Qf7');
    expect(looseKey('exd5')).toBe('exd5');
    expect(looseKey('O-O-O+')).toBe('O-O-O');
  });
});

describe('llm: decodificación del streaming', () => {
  it('reconstruye líneas SSE partidas entre chunks', () => {
    const d = new SseDecoder();
    const a = d.push('data: {"choices":[{"delta":{"content":"Ho"}}]}\n\ndata: {"cho');
    const b = d.push('ices":[{"delta":{"content":"la"}}]}\r\n\r\ndata: [DONE]\n\n');
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(2);
    expect([...a, ...b].map((p) => parseDelta(p)).map((x) => x.content).join('')).toBe('Hola');
    expect(parseDelta('[DONE]').done).toBe(true);
  });

  it('descarta el razonamiento (reasoning_content) y los errores del servidor se propagan', () => {
    expect(parseDelta('{"choices":[{"delta":{"reasoning_content":"pensando","content":null}}]}').content).toBe('');
    expect(() => parseDelta('{"error":{"message":"modelo no cargado"}}')).toThrow('modelo no cargado');
  });

  it('quita <think> aunque las etiquetas lleguen partidas', () => {
    const f = new ThinkFilter();
    const parts = ['Hola <th', 'ink>dudo mucho', ' esto</thi', 'nk>\n\nLa idea es', ' clara.'];
    const out = parts.map((p) => f.push(p)).join('') + f.flush();
    expect(out).toBe('Hola La idea es clara.');
    const g = new ThinkFilter();
    expect(g.push('a < b y c') + g.flush()).toBe('a < b y c');
  });

  it('joinUrl y chatModels', () => {
    expect(joinUrl('http://localhost:1234/v1/', '/models')).toBe('http://localhost:1234/v1/models');
    expect(chatModels({ data: [{ id: 'qwen' }, { id: 'text-embedding-nomic' }] })).toEqual(['qwen']);
    expect(chatModels(null)).toEqual([]);
  });
});

import {
  buildFen, checkPosition, cropSquares, gridToPlacement, guessBottom, guessCastling, guessTurn, perspectiveCoeffs,
  placementToGrid, rectifyBoard, rgbaToGray, rotateGrid, squareSizeOf, labelsToGrid, CROP,
  type Quad,
} from './index';

describe('escáner: posición', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

  it('ida y vuelta entre cuadrícula y FEN', () => {
    const g = placementToGrid(START);
    expect(g).toHaveLength(64);
    expect(gridToPlacement(g)).toBe(START);
    expect(gridToPlacement(placementToGrid('8/8/8/4k3/8/8/4P3/4K3'))).toBe('8/8/8/4k3/8/8/4P3/4K3');
    expect(() => placementToGrid('8/8/8')).toThrow();
  });

  it('adivina de qué lado está el tablero y los enroques', () => {
    const g = placementToGrid(START);
    expect(guessBottom(g)).toBe('w');
    expect(guessBottom(rotateGrid(g))).toBe('b');
    expect(guessCastling(g)).toBe('KQkq');
    expect(guessCastling(placementToGrid('r3k2r/8/8/8/8/8/8/R3K3'))).toBe('Qkq');
    expect(guessCastling(placementToGrid('4k3/8/8/8/8/8/8/4K3'))).toBe('-');
    expect(buildFen(g, 'w')).toBe(`${START} w KQkq - 0 1`);
  });

  it('valida la posición', () => {
    expect(checkPosition(`${START} w KQkq - 0 1`)).toEqual([]);
    expect(checkPosition('8/8/8/8/8/8/8/4K3 w - - 0 1').map((i) => i.text)).toContain('Falta el rey negro.');
    expect(checkPosition('4k2k/8/8/8/8/8/8/4K3 w - - 0 1').map((i) => i.text)).toContain('Hay 2 reyes negros.');
    expect(checkPosition('P3k3/8/8/8/8/8/8/4K3 w - - 0 1').some((i) => i.text.includes('peón'))).toBe(true);
    // rey negro en jaque y mueven las blancas: imposible
    expect(checkPosition('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1').some((i) => i.level === 'error' && i.text.includes('jaque'))).toBe(true);
    expect(checkPosition('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1')).toEqual([]);
  });

  it('el turno se deduce del jaque', () => {
    expect(guessTurn(placementToGrid('4k3/8/8/8/8/8/4R3/4K3'))).toBe('b');
    expect(guessTurn(placementToGrid(START))).toBe('w');
  });
});

describe('escáner: geometría', () => {
  // Imagen gris 220×200: tablero de 8×20 px en (30,20), casillas alternando 60 / 200; resto 128.
  const W = 220, H = 200, S0 = 20, OX = 30, OY = 20;
  const img = new Uint8Array(W * H).fill(128);
  for (let y = 0; y < 8 * S0; y++) for (let x = 0; x < 8 * S0; x++) {
    img[(OY + y) * W + OX + x] = (Math.floor(y / S0) + Math.floor(x / S0)) % 2 === 0 ? 200 : 60;
  }
  const gray = { data: img, width: W, height: H };
  const quad: Quad = [[OX, OY], [OX + 8 * S0, OY], [OX + 8 * S0, OY + 8 * S0], [OX, OY + 8 * S0]];

  it('mide la casilla y endereza el tablero', () => {
    expect(squareSizeOf(quad)).toBeCloseTo(S0, 5);
    const { board, S } = rectifyBoard(gray, quad);
    expect(S).toBe(20);
    const N = 8 * S;
    expect(board[5 * N + 5]).toBe(200);        // casilla a8 (clara)
    expect(board[5 * N + S + 5]).toBe(60);     // b8 (oscura)
    expect(board[(7 * S + 5) * N + 7 * S + 5]).toBe(200); // h1 es clara también en este patrón (7+7 par)
  });

  it('una rotación de 90° de las esquinas gira el tablero', () => {
    const rot: Quad = [quad[3], quad[0], quad[1], quad[2]];
    const a = rectifyBoard(gray, quad).board;
    const b = rectifyBoard(gray, rot).board;
    const N = 160;
    // en un tablero que alterna, girar 90° invierte el color de la casilla (0,0)
    expect(a[5 * N + 5]).toBe(200);
    expect(b[5 * N + 5]).toBe(60);
  });

  it('coeficientes: esquinas del cuadrado de salida caen en las esquinas dadas', () => {
    const skew: Quad = [[10, 5], [210, 15], [200, 190], [0, 180]];
    const [a, b, c, d, e, f, g, h] = perspectiveCoeffs(skew, 100) as number[] as [number, number, number, number, number, number, number, number];
    const map = (x: number, y: number) => { const den = g * x + h * y + 1; return [(a * x + b * y + c) / den, (d * x + e * y + f) / den]; };
    for (const [[x, y], [u, v]] of [[[0, 0], skew[0]], [[100, 0], skew[1]], [[100, 100], skew[2]], [[0, 100], skew[3]]] as const) {
      const [mu, mv] = map(x, y);
      expect(mu).toBeCloseTo(u, 6);
      expect(mv).toBeCloseTo(v, 6);
    }
  });

  it('recorta 64 casillas de 32×32 con margen: el centro conserva el color de su casilla', () => {
    const { board, S } = rectifyBoard(gray, quad);
    const crops = cropSquares(board, S);
    expect(crops).toHaveLength(64 * CROP * CROP);
    const center = (i: number) => crops[i * CROP * CROP + 16 * CROP + 16]!;
    expect(center(0)).toBe(200);   // a8
    expect(center(1)).toBe(60);    // b8
    expect(center(9)).toBe(200);   // b7
    // la esquina del recorte ya mezcla con la casilla vecina por el margen del 12 %
    expect(crops[0]).toBe(200);    // fuera del tablero se repite el borde
  });

  it('rgbaToGray usa los coeficientes de PIL y labelsToGrid mapea clases', () => {
    expect(rgbaToGray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255], 4, 1).data).toEqual(new Uint8Array([76, 150, 29, 255]));
    expect(labelsToGrid(Array.from({ length: 64 }, (_, i) => (i === 4 ? 12 : i === 60 ? 6 : 0)))[4]).toBe('k');
    expect(labelsToGrid(Array.from({ length: 64 }, (_, i) => (i === 60 ? 6 : 0)))[60]).toBe('K');
  });
});

import { detectBoard } from './index';

describe('escáner: detección del tablero', () => {
  // Pseudoaleatorio determinista.
  const rnd = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

  function scene(W: number, H: number, S: number, ox: number, oy: number, seed: number) {
    const r = rnd(seed);
    const data = new Uint8Array(W * H);
    for (let i = 0; i < data.length; i++) data[i] = 90 + Math.floor(r() * 60); // fondo ruidoso
    for (let y = 0; y < 8 * S; y++) for (let x = 0; x < 8 * S; x++) {
      data[(oy + y) * W + ox + x] = (Math.floor(y / S) + Math.floor(x / S)) % 2 === 0 ? 225 : 120;
    }
    // "piezas": manchas oscuras o claras en la mitad de las casillas
    for (let q = 0; q < 64; q++) {
      if (r() < 0.5) continue;
      const cx = ox + (q % 8) * S + S / 2, cy = oy + Math.floor(q / 8) * S + S / 2, v = r() < 0.5 ? 20 : 250;
      for (let dy = -S * 0.3; dy <= S * 0.3; dy++) for (let dx = -S * 0.25; dx <= S * 0.25; dx++) data[Math.round(cy + dy) * W + Math.round(cx + dx)] = v;
    }
    return { data, width: W, height: H };
  }

  it.each([
    [500, 400, 40, 70, 30],
    [640, 640, 64, 60, 60],
    [900, 700, 50, 380, 150],
    [300, 300, 30, 20, 40],
  ])('encuentra el tablero en una escena %ix%i (casilla %i)', (W, H, S, ox, oy) => {
    const d = detectBoard(scene(W, H, S, ox, oy, W + S));
    expect(d).not.toBeNull();
    const tol = S * 0.2;
    const [tl, , br] = d!.quad;
    expect(Math.abs(tl[0] - ox)).toBeLessThanOrEqual(tol);
    expect(Math.abs(tl[1] - oy)).toBeLessThanOrEqual(tol);
    expect(Math.abs(br[0] - (ox + 8 * S))).toBeLessThanOrEqual(tol);
    expect(Math.abs(br[1] - (oy + 8 * S))).toBeLessThanOrEqual(tol);
    expect(d!.score).toBeGreaterThan(8);
  });

  it('en ruido sin tablero el puntaje es bajo', () => {
    const r = rnd(5);
    const data = new Uint8Array(400 * 300).map(() => Math.floor(r() * 255));
    const d = detectBoard({ data, width: 400, height: 300 });
    expect(d === null || d.score < 8).toBe(true);
  });
});
