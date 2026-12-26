/** Puntuación UCI: centipeones o mate en N jugadas, SIEMPRE desde el punto de vista del lado que mueve. */
export interface Score {
  cp?: number;
  mate?: number;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  score: Score;
  /** Variante principal en notación UCI (e2e4 e7e5 ...) */
  pv: string[];
}

export interface PositionAnalysis {
  fen: string;
  depth: number;
  lines: EngineLine[];
  /** Jugada elegida por el motor (UCI), si la búsqueda terminó. */
  bestMove?: string;
}

export interface EngineProvider {
  readonly name: string;
  analyze(
    fen: string,
    opts: { depth?: number; multipv?: number; signal?: AbortSignal; onInfo?: (a: PositionAnalysis) => void },
  ): Promise<PositionAnalysis>;
  stop(): void;
  dispose(): void;
}

export type MoveClass = 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export type Color = 'w' | 'b';

export interface ParsedMove {
  ply: number;
  color: Color;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
}

export interface ParsedGame {
  headers: Record<string, string>;
  startFen: string;
  moves: ParsedMove[];
}

export interface MoveReview {
  ply: number;
  color: Color;
  san: string;
  uci: string;
  bestUci?: string;
  bestSan?: string;
  /** Evaluación (cp, perspectiva de blancas) antes y después de la jugada. */
  evalBeforeCp: number;
  evalAfterCp: number;
  winBefore: number;
  winAfter: number;
  cpLoss: number;
  winLoss: number;
  accuracy: number;
  cls: MoveClass;
}

export interface SideSummary {
  acpl: number;
  accuracy: number;
  counts: Record<MoveClass, number>;
}

export interface GameReview {
  moves: MoveReview[];
  white: SideSummary;
  black: SideSummary;
}
