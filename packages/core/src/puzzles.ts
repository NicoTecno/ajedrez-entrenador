import { Chess } from 'chess.js';

export interface Puzzle {
  id: string;
  /** Posición ANTES de la primera jugada de la solución (que es del rival). */
  fen: string;
  /** moves[0] = jugada del rival que plantea el problema; luego alternan tú, rival, tú… */
  moves: string[];
  rating: number;
  themes: string[];
}

export type Area = 'tactica' | 'ataque' | 'mates' | 'defensa' | 'finales' | 'combinaciones';

export interface ThemeInfo { key: string; label: string; area: Area; hint: string }

export const AREAS: Array<{ key: Area; label: string; desc: string }> = [
  { key: 'tactica', label: 'Tácticas', desc: 'Los motivos básicos: horquillas, clavadas, desviaciones…' },
  { key: 'ataque', label: 'Ataque', desc: 'Atacar al rey y convertir la iniciativa en ventaja.' },
  { key: 'mates', label: 'Mates', desc: 'Patrones de mate y mates en 1 a 4 jugadas.' },
  { key: 'defensa', label: 'Defensa', desc: 'Encontrar la única jugada que salva la posición.' },
  { key: 'finales', label: 'Finales', desc: 'Táctica en finales de peones, torres, alfiles y caballos.' },
  { key: 'combinaciones', label: 'Combinaciones', desc: 'Sacrificios y líneas largas, incluidas partidas de maestros.' },
];

export const THEMES: ThemeInfo[] = [
  // Tácticas
  { key: 'fork', label: 'Horquilla', area: 'tactica', hint: 'Una pieza ataca dos o más a la vez.' },
  { key: 'pin', label: 'Clavada', area: 'tactica', hint: 'Una pieza no puede moverse sin exponer otra más valiosa.' },
  { key: 'skewer', label: 'Ensartada', area: 'tactica', hint: 'Atacás una pieza valiosa y, al retirarse, cae la de atrás.' },
  { key: 'discoveredAttack', label: 'Ataque descubierto', area: 'tactica', hint: 'Mover una pieza abre la línea de otra.' },
  { key: 'deflection', label: 'Desviación', area: 'tactica', hint: 'Alejás a una pieza defensora de su tarea.' },
  { key: 'attraction', label: 'Atracción', area: 'tactica', hint: 'Forzás a una pieza rival a una casilla fatal.' },
  { key: 'interference', label: 'Interferencia', area: 'tactica', hint: 'Cortás la comunicación entre dos piezas rivales.' },
  { key: 'clearance', label: 'Despeje', area: 'tactica', hint: 'Liberás una casilla o línea para una pieza propia.' },
  { key: 'xRayAttack', label: 'Rayos X', area: 'tactica', hint: 'Una pieza actúa “a través” de otra.' },
  { key: 'hangingPiece', label: 'Pieza colgada', area: 'tactica', hint: 'Una pieza rival sin defensa suficiente.' },
  { key: 'trappedPiece', label: 'Pieza atrapada', area: 'tactica', hint: 'Una pieza sin casillas seguras para escapar.' },
  { key: 'capturingDefender', label: 'Eliminar al defensor', area: 'tactica', hint: 'Capturás la pieza que protege a otra.' },
  { key: 'intermezzo', label: 'Jugada intermedia', area: 'tactica', hint: 'Una jugada inesperada antes de la recaptura obvia.' },
  { key: 'quietMove', label: 'Jugada tranquila', area: 'tactica', hint: 'Sin jaques ni capturas, pero decisiva.' },
  { key: 'zugzwang', label: 'Zugzwang', area: 'tactica', hint: 'Al rival le conviene no mover, pero debe hacerlo.' },
  { key: 'advancedPawn', label: 'Peón avanzado', area: 'tactica', hint: 'Un peón cerca de coronar condiciona todo.' },
  { key: 'promotion', label: 'Promoción', area: 'tactica', hint: 'Coronar un peón como idea táctica.' },
  { key: 'underPromotion', label: 'Subpromoción', area: 'tactica', hint: 'A veces coronar caballo, alfil o torre es lo mejor.' },
  { key: 'enPassant', label: 'Captura al paso', area: 'tactica', hint: 'Recordá que existe y cuándo aplica.' },
  // Ataque
  { key: 'kingsideAttack', label: 'Ataque al flanco de rey', area: 'ataque', hint: 'Piezas y peones contra el rey enrocado corto.' },
  { key: 'queensideAttack', label: 'Ataque al flanco de dama', area: 'ataque', hint: 'Ataque contra el rey enrocado largo.' },
  { key: 'attackingF2F7', label: 'Ataque a f2/f7', area: 'ataque', hint: 'El punto más débil antes del enroque.' },
  { key: 'exposedKing', label: 'Rey expuesto', area: 'ataque', hint: 'Un rey sin refugio se persigue con jaques y piezas.' },
  { key: 'doubleCheck', label: 'Jaque doble', area: 'ataque', hint: 'Dos piezas dan jaque a la vez: solo cabe mover el rey.' },
  { key: 'sacrifice', label: 'Sacrificio', area: 'ataque', hint: 'Material a cambio de iniciativa, ataque o mate.' },
  // Mates
  { key: 'mateIn1', label: 'Mate en 1', area: 'mates', hint: 'Buscá primero todos los jaques.' },
  { key: 'mateIn2', label: 'Mate en 2', area: 'mates', hint: 'Una jugada forzante y luego el mate.' },
  { key: 'mateIn3', label: 'Mate en 3', area: 'mates', hint: 'Calculá solo con jugadas forzadas.' },
  { key: 'mateIn4', label: 'Mate en 4', area: 'mates', hint: 'Visualizá varias jugadas hacia adelante.' },
  { key: 'backRankMate', label: 'Mate del pasillo', area: 'mates', hint: 'El rey atrapado por sus propios peones en la última fila.' },
  { key: 'smotheredMate', label: 'Mate ahogado', area: 'mates', hint: 'El caballo mata a un rey rodeado de sus piezas.' },
  { key: 'anastasiaMate', label: 'Mate de Anastasia', area: 'mates', hint: 'Caballo y torre contra un rey junto al borde.' },
  { key: 'arabianMate', label: 'Mate árabe', area: 'mates', hint: 'Torre y caballo en la esquina.' },
  { key: 'bodenMate', label: 'Mate de Boden', area: 'mates', hint: 'Dos alfiles cruzados.' },
  { key: 'doubleBishopMate', label: 'Mate de dos alfiles', area: 'mates', hint: 'Dos alfiles en diagonales paralelas.' },
  { key: 'dovetailMate', label: 'Mate de cola de milano', area: 'mates', hint: 'Dama pegada al rey con casillas de huida tapadas.' },
  { key: 'hookMate', label: 'Mate del gancho', area: 'mates', hint: 'Torre, caballo y peón.' },
  // Defensa
  { key: 'defensiveMove', label: 'Jugada defensiva', area: 'defensa', hint: 'Hay una amenaza: hallá la única defensa.' },
  { key: 'equality', label: 'Salvar la partida', area: 'defensa', hint: 'Estás peor: buscá tablas o neutralizar.' },
  // Finales
  { key: 'endgame', label: 'Finales en general', area: 'finales', hint: 'Táctica con pocas piezas.' },
  { key: 'pawnEndgame', label: 'Finales de peones', area: 'finales', hint: 'Oposición, casillas clave y cuenta de tempos.' },
  { key: 'rookEndgame', label: 'Finales de torres', area: 'finales', hint: 'Actividad de la torre y del rey.' },
  { key: 'bishopEndgame', label: 'Finales de alfiles', area: 'finales', hint: 'Color de casillas y peones.' },
  { key: 'knightEndgame', label: 'Finales de caballos', area: 'finales', hint: 'Los caballos son lentos: cuenta los tiempos.' },
  { key: 'queenEndgame', label: 'Finales de damas', area: 'finales', hint: 'Jaques perpetuos y peones pasados.' },
  { key: 'queenRookEndgame', label: 'Dama y torre', area: 'finales', hint: 'Material pesado: el rey expuesto decide.' },
  // Combinaciones
  { key: 'long', label: 'Combinaciones largas', area: 'combinaciones', hint: 'Tres jugadas tuyas o más.' },
  { key: 'veryLong', label: 'Muy largas', area: 'combinaciones', hint: 'Cuatro o más jugadas propias: calculá con orden.' },
  { key: 'masterVsMaster', label: 'Partidas de maestros', area: 'combinaciones', hint: 'Posiciones reales de partidas entre maestros.' },
  { key: 'superGM', label: 'De supergrandes maestros', area: 'combinaciones', hint: 'Partidas del máximo nivel.' },
];

export const THEME_BY_KEY: Record<string, ThemeInfo> = Object.fromEntries(THEMES.map((t) => [t.key, t]));
export const themesOfArea = (a: Area) => THEMES.filter((t) => t.area === a);

// ───────── datos ─────────
type Row = [string, string, string, number, string];
let cache: Promise<Puzzle[]> | null = null;

/** Carga diferida del subconjunto curado (generado con scripts/build-puzzles.mjs). */
export function loadPuzzles(): Promise<Puzzle[]> {
  return (cache ??= import('./data/puzzles.json').then((m) =>
    (m.default as unknown as Row[]).map(([id, fen, moves, rating, themes]) => ({
      id, fen, moves: moves.split(' '), rating, themes: themes.split(' '),
    })),
  ));
}

export function puzzlesWithTheme(all: Puzzle[], theme: string): Puzzle[] {
  return all.filter((p) => p.themes.includes(theme));
}

// ───────── rating ─────────
export const START_RATING = 1200;

/** Elo con K alto al principio y más estable después. */
export function updateRating(rating: number, puzzleRating: number, solved: boolean, played: number): number {
  const k = played < 30 ? 40 : played < 100 ? 28 : 20;
  const expected = 1 / (1 + 10 ** ((puzzleRating - rating) / 400));
  return Math.max(400, Math.min(3000, Math.round(rating + k * ((solved ? 1 : 0) - expected))));
}

/** Elige un puzzle cercano al rating del usuario (±spread), evitando los ya resueltos. */
export function pickPuzzle(
  pool: Puzzle[], rating: number, exclude: Set<string>, rng: () => number = Math.random, spread = 150,
): Puzzle | undefined {
  const free = pool.filter((p) => !exclude.has(p.id));
  const source = free.length > 0 ? free : pool;
  for (const s of [spread, spread * 2, spread * 4, 4000]) {
    const near = source.filter((p) => Math.abs(p.rating - rating) <= s);
    if (near.length > 0) return near[Math.floor(rng() * near.length)];
  }
  return undefined;
}

// ───────── desarrollo de un puzzle ─────────
export interface PuzzleStart { fen: string; orientation: 'w' | 'b'; setupMove: string; setupSan: string }

/** Aplica la jugada inicial del rival y devuelve la posición que ve el usuario. */
export function startPuzzle(p: Puzzle): PuzzleStart {
  const c = new Chess(p.fen);
  const first = p.moves[0]!;
  const m = c.move({ from: first.slice(0, 2), to: first.slice(2, 4), promotion: first[4] });
  return { fen: c.fen(), orientation: c.turn(), setupMove: first, setupSan: m.san };
}

export type Verdict =
  | { kind: 'wrong' }
  /** Correcta; si `reply` existe, es la respuesta automática del rival. `solved` si no queda nada por jugar. */
  | { kind: 'correct'; uci: string; fenAfter: string; san: string; solved: boolean; reply?: { uci: string; san: string; fenAfter: string } };

/**
 * `step` es el índice en `moves` de la jugada que debe hacer el usuario (1, 3, 5…).
 * Se acepta cualquier jugada que dé mate (como en Lichess), aunque no sea la de la solución.
 */
export function judgeMove(p: Puzzle, step: number, fen: string, from: string, to: string): Verdict {
  const expected = p.moves[step];
  if (!expected) return { kind: 'wrong' };
  const c = new Chess(fen);
  let promo = expected.length > 4 && expected.slice(0, 4) === from + to ? expected[4] : 'q';
  let mv;
  try { mv = c.move({ from, to, promotion: promo }); } catch { return { kind: 'wrong' }; }
  const uci = mv.from + mv.to + (mv.promotion ?? '');
  const matches = from + to === expected.slice(0, 4);
  if (!matches && !c.isCheckmate()) return { kind: 'wrong' };
  const fenAfter = c.fen();
  const solved = c.isCheckmate() || step >= p.moves.length - 1;
  if (solved) return { kind: 'correct', uci, fenAfter, san: mv.san, solved: true };
  const r = p.moves[step + 1]!;
  const rm = c.move({ from: r.slice(0, 2), to: r.slice(2, 4), promotion: r[4] });
  promo = rm.promotion ?? '';
  return {
    kind: 'correct', uci, fenAfter, san: mv.san, solved: false,
    reply: { uci: rm.from + rm.to + promo, san: rm.san, fenAfter: c.fen() },
  };
}

/** Solución completa en SAN desde la posición ya planteada. */
export function solutionSan(p: Puzzle): string[] {
  const c = new Chess(p.fen);
  const out: string[] = [];
  p.moves.forEach((u, i) => {
    const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    if (i > 0) out.push(m.san);
  });
  return out;
}
