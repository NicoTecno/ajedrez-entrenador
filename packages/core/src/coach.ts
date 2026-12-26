import { Chess } from 'chess.js';
import type { Color, MoveReview, PositionAnalysis, Score } from './types';
import { scoreToCp } from './eval';
import { PHASE_LABEL, phaseOf } from './checkup';
import { CLASS_NAME } from './coachLabels';

/**
 * Coach IA — principio de diseño: **el motor calcula, el modelo solo explica**.
 * Todo lo que el modelo puede afirmar sobre la posición (evaluación, líneas, material, jugada anterior)
 * llega en un bloque de hechos armado acá con Stockfish; el verificador de abajo después revisa que las
 * jugadas que cite sean legales en alguna de las posiciones de esos hechos.
 */

export const COACH_SYSTEM_PROMPT = `Sos un entrenador de ajedrez que explica en español, con voseo sobrio (sin muletillas ni modismos exagerados), claro y didáctico. Escribí SOLO en español: nada de palabras en chino, inglés suelto u otros alfabetos. Hablás con alguien que quiere llegar a un nivel muy alto, así que no simplifiques de más, pero explicá las ideas con palabras, no solo con variantes.

REGLAS (importan más que cualquier otra cosa):
1. Stockfish ya calculó. Los HECHOS que te paso (evaluación, líneas, material, jugada anterior) son la verdad. No los contradigas y no los recalcules.
2. La "mejor jugada" es SIEMPRE la de la línea 1 del motor; las demás líneas son alternativas. Si el usuario pregunta por la mejor jugada, es esa. No inventes jugadas, evaluaciones ni variantes. Si citás una jugada, tiene que salir de las líneas de los HECHOS o ser una jugada legal de la posición. Si no estás seguro de que una jugada sea buena o siquiera legal, no la menciones.
3. Escribí las jugadas en notación algebraica estándar en inglés (N, B, R, Q, K; por ejemplo Nf3, Bxe5, O-O), igual que en los HECHOS. Nunca uses letras españolas para las piezas.
4. Usá la clasificación EXACTA de la revisión ("un error" no es "un error grave"; no la exageres ni la suavices) y asociá cada evaluación únicamente a la línea a la que pertenece. Si no sabés a qué línea corresponde un número, no lo cites.
5. Si la pregunta necesita un cálculo que no está en los HECHOS, decilo ("eso habría que calcularlo con el motor") en vez de adivinar.
6. Si hay fragmentos de libros, usalos solo si realmente aplican a esta posición y nombrá la fuente. Si no aplican, ignoralos.
7. Respondé breve: 3 a 8 oraciones o una lista corta. Explicá el PORQUÉ (ideas, planes, estructura, seguridad del rey, actividad de piezas, tácticas), no solo el qué. Cerrá con una idea concreta para llevarse.`;

const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const SIDE: Record<Color, string> = { w: 'blancas', b: 'negras' };

/** Texto de evaluación desde el punto de vista de las blancas (la perspectiva "natural" del lector). */
export function describeEval(score: Score, sideToMove: Color): string {
  const sign = sideToMove === 'w' ? 1 : -1;
  if (score.mate !== undefined && score.mate !== 0) {
    const m = score.mate * sign; // + = mate a favor de blancas
    return `mate en ${Math.abs(score.mate)} a favor de las ${m > 0 ? 'blancas' : 'negras'}`;
  }
  const cp = scoreToCp(score) * sign;
  const a = Math.abs(cp);
  const who = cp > 0 ? 'blancas' : 'negras';
  const num = `${cp > 0 ? '+' : cp < 0 ? '−' : ''}${(a / 100).toFixed(2)}`;
  if (a < 25) return `${num} (igualada)`;
  if (a < 100) return `${num} (ligera ventaja de las ${who})`;
  if (a < 250) return `${num} (ventaja clara de las ${who})`;
  if (a < 600) return `${num} (gran ventaja de las ${who})`;
  return `${num} (ventaja decisiva de las ${who})`;
}

export function materialSummary(fen: string): string {
  const board = new Chess(fen).board();
  const count: Record<Color, Record<string, number>> = { w: {}, b: {} };
  const total: Record<Color, number> = { w: 0, b: 0 };
  for (const row of board) {
    for (const sq of row) {
      if (!sq || sq.type === 'k') continue;
      count[sq.color][sq.type] = (count[sq.color][sq.type] ?? 0) + 1;
      total[sq.color] += PIECE_VALUE[sq.type]!;
    }
  }
  const list = (c: Color) => ['q', 'r', 'b', 'n', 'p'].filter((t) => count[c][t]).map((t) => `${count[c][t]}${t.toUpperCase()}`).join(' ') || 'solo rey';
  const diff = total.w - total.b;
  const balance = diff === 0 ? 'material igual' : `${diff > 0 ? 'blancas' : 'negras'} ganan por ${Math.abs(diff)} punto${Math.abs(diff) === 1 ? '' : 's'} de material`;
  return `blancas ${list('w')} (${total.w}) · negras ${list('b')} (${total.b}) · ${balance}`;
}

/** PV en UCI → lista de SAN (se corta en la primera jugada ilegal) y las posiciones que recorre. */
export function pvSan(fen: string, pv: string[], maxPlies = 10): { san: string[]; text: string; fens: string[] } {
  const c = new Chess(fen);
  const san: string[] = [];
  const fens: string[] = [fen];
  const parts: string[] = [];
  for (const uci of pv.slice(0, maxPlies)) {
    try {
      const white = c.turn() === 'w';
      const num = c.moveNumber();
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      san.push(m.san);
      fens.push(c.fen());
      parts.push(white ? `${num}.${m.san}` : parts.length === 0 ? `${num}...${m.san}` : m.san);
    } catch {
      break;
    }
  }
  return { san, text: parts.join(' '), fens };
}

export interface CoachPassage { source: string; loc: string; text: string }

export interface CoachContext {
  fen: string;
  analysis: PositionAnalysis;
  opening?: { eco: string; name: string };
  /** Jugada que llevó a esta posición, con su revisión si existe. */
  lastMove?: { ply: number; san: string; color: Color; fenBefore: string };
  review?: MoveReview;
  passages?: CoachPassage[];
}

export interface CoachFacts {
  text: string;
  /** Posiciones sobre las que el modelo puede citar jugadas (raíz, recorrido de cada línea, posición previa). */
  fens: string[];
}

const MAX_PASSAGE = 600;

export function buildFacts(ctx: CoachContext): CoachFacts {
  const chess = new Chess(ctx.fen);
  const turn = chess.turn();
  const fens = new Set<string>([ctx.fen]);
  const out: string[] = [];

  out.push(`POSICIÓN (FEN): ${ctx.fen}`);
  const state = chess.isCheckmate() ? `Jaque mate: ganan las ${SIDE[turn === 'w' ? 'b' : 'w']}.`
    : chess.isStalemate() ? 'Rey ahogado: tablas.'
    : chess.isDraw() ? 'Posición de tablas.'
    : `Mueven las ${SIDE[turn]}${chess.inCheck() ? ' (están en jaque)' : ''}.`;
  out.push(`${state} Jugada nº ${chess.moveNumber()}. Fase: ${PHASE_LABEL[phaseOf(ctx.fen)].toLowerCase()}.`);
  if (ctx.opening) out.push(`Apertura: ${ctx.opening.eco} ${ctx.opening.name}.`);
  out.push(`Material: ${materialSummary(ctx.fen)}.`);

  if (ctx.lastMove) {
    const n = Math.ceil(ctx.lastMove.ply / 2);
    out.push(`Última jugada: ${n}${ctx.lastMove.color === 'w' ? '.' : '...'}${ctx.lastMove.san} (de las ${SIDE[ctx.lastMove.color]}).`);
    fens.add(ctx.lastMove.fenBefore);
  }
  const r = ctx.review;
  if (r) {
    const bits = [`Revisión de Stockfish de esa jugada: ${CLASS_NAME[r.cls]}`];
    if (r.cls !== 'best') {
      bits.push(`le costó ${r.winLoss.toFixed(0)} puntos de probabilidad de ganar`);
      if (r.bestSan && r.bestSan !== r.san) bits.push(`la mejor era ${r.bestSan}`);
    }
    out.push(`${bits.join('; ')}.`);
  }

  const lines = ctx.analysis.lines.filter((l) => l.pv.length > 0);
  if (lines.length && !chess.isGameOver()) {
    const parsed = lines.map((l) => ({ l, p: pvSan(ctx.fen, l.pv, 10) }));
    parsed.forEach(({ p }) => p.fens.forEach((f) => fens.add(f)));
    const bestSan = parsed[0]?.p.san[0];
    if (bestSan) out.push(`MEJOR JUGADA según Stockfish: ${turn === 'w' ? '' : `${chess.moveNumber()}...`}${bestSan} (es la línea 1).`);
    out.push(`Análisis de Stockfish (profundidad ${ctx.analysis.depth}). Evaluaciones desde el punto de vista de las blancas:`);
    parsed.forEach(({ l, p }, i) => {
      out.push(`  ${i + 1}) ${i === 0 ? '[mejor] ' : '[alternativa] '}${describeEval(l.score, turn)}: ${p.text}`);
    });
  }

  const passages = (ctx.passages ?? []).filter((p) => p.text.trim());
  if (passages.length) {
    out.push('Fragmentos de los libros del usuario (usalos solo si aplican):');
    passages.forEach((p, i) => out.push(`  [${i + 1}] ${p.source} · ${p.loc}: «${p.text.replace(/\s+/g, ' ').trim().slice(0, MAX_PASSAGE)}»`));
  }
  return { text: out.join('\n'), fens: [...fens] };
}

/** Preguntas rápidas de la interfaz. */
export type CoachAction = 'explain' | 'plan' | 'why';
export const COACH_ACTIONS: Record<CoachAction, { label: string; prompt: string }> = {
  explain: { label: 'Explicá la posición', prompt: 'Explicame esta posición: quién está mejor y por qué, y cuál es la idea detrás de la mejor jugada que marca el motor.' },
  plan: { label: '¿Cuál es el plan?', prompt: '¿Cuál es el plan para el lado que mueve? Pensalo en términos de estructura, piezas y rey, y apoyate en las líneas del motor.' },
  why: { label: '¿Por qué fue un error?', prompt: 'Explicame por qué la última jugada fue un error y qué debería haber visto antes de jugarla. Usá la revisión y la jugada que marca el motor.' },
};

/* ---------------- Verificador de jugadas citadas ---------------- */

const MOVE_RE = /(?<![A-Za-z0-9])(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8]=[QRBN])[+#]?(?![A-Za-z0-9])/g;

/** Clave "floja": ignora +, #, !, ?, desambiguación y 'x' en piezas, para no marcar como falsa una jugada bien pensada. */
export function looseKey(san: string): string {
  const s = san.replace(/[+#!?]/g, '');
  if (s.startsWith('O-O')) return s;
  const piece = /^[KQRBN]/.test(s) ? s[0]! : '';
  if (piece) return piece + s.slice(-2);
  return s; // peón: exd5, e8=Q
}

/**
 * Devuelve las jugadas citadas en `reply` que NO son legales en ninguna de las posiciones de `fens`.
 * No juzga si una jugada es buena: solo detecta jugadas imposibles (piezas que no existen, casillas inalcanzables).
 * Los empujes de peón sueltos ("e4") no se revisan porque suelen nombrar una casilla, no una jugada.
 */
export function unverifiedMoves(reply: string, fens: string[]): string[] {
  const known = new Set<string>();
  const addMoves = (f: string) => {
    try {
      for (const m of new Chess(f).moves()) known.add(looseKey(m));
    } catch { /* FEN inválida (por ejemplo, rey rival en jaque al invertir el turno): se ignora */ }
  };
  for (const f of fens) {
    addMoves(f);
    // También las jugadas del bando que NO mueve: así se pueden explicar amenazas ("si pasás, Bxc6").
    const p = f.split(' ');
    if (p.length >= 4) addMoves([p[0], p[1] === 'w' ? 'b' : 'w', p[2], '-', ...p.slice(4)].join(' '));
  }
  const seen = new Set<string>();
  const bad: string[] = [];
  for (const match of reply.matchAll(MOVE_RE)) {
    const token = match[0];
    if (seen.has(token)) continue;
    seen.add(token);
    if (!known.has(looseKey(token))) bad.push(token);
  }
  return bad;
}
