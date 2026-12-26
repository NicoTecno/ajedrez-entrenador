import data from './data/bots.json';

/** Un rival: Stockfish con la fuerza recortada. `elo` es una referencia aproximada, no una medición. */
export interface BotLevel {
  id: string;
  name: string;
  blurb: string;
  elo: number;
  /** UCI_Elo (el motor lo admite entre 1320 y 3190). */
  uciElo?: number;
  /** Skill Level 0-20, para los niveles por debajo de lo que permite UCI_Elo. */
  skill?: number;
  depth?: number;
  movetime: number;
  /** Probabilidad de jugar una jugada legal cualquiera (los niveles más bajos). */
  blunder?: number;
}

export const BOT_LEVELS = data as BotLevel[];
export const botById = (id: string): BotLevel => BOT_LEVELS.find((b) => b.id === id) ?? BOT_LEVELS[3]!;

/** Opciones UCI a configurar en el motor que juega por este nivel. */
export function botOptions(l: BotLevel): Record<string, string | number | boolean> {
  const o: Record<string, string | number | boolean> = { MultiPV: 1 };
  if (l.uciElo) { o.UCI_LimitStrength = true; o.UCI_Elo = l.uciElo; o['Skill Level'] = 20; }
  else if (l.skill !== undefined) { o.UCI_LimitStrength = false; o['Skill Level'] = l.skill; }
  else { o.UCI_LimitStrength = false; o['Skill Level'] = 20; }
  return o;
}

/** Parámetros del comando `go`. */
export function botGo(l: BotLevel): string {
  return l.depth ? `depth ${l.depth} movetime ${l.movetime}` : `movetime ${l.movetime}`;
}

export function shouldBlunder(l: BotLevel, rng: () => number = Math.random): boolean {
  return (l.blunder ?? 0) > 0 && rng() < (l.blunder ?? 0);
}
