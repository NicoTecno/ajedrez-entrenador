import data from './data/endgames.json';
import { CP_CAP } from './eval';

export interface EndgameDef {
  id: string;
  name: string;
  group: string;
  level: 1 | 2 | 3;
  /** Color que controla el usuario. Si no le toca mover, empieza el motor. */
  side: 'w' | 'b';
  goal: 'win' | 'draw';
  fen: string;
  idea: string;
  /** Umbrales de verificación con Stockfish (scripts/verify-endgames.mjs). */
  min?: number;
  tol?: number;
}

export const ENDGAMES = data as unknown as EndgameDef[];

export function endgameGroups(): Array<{ group: string; items: EndgameDef[] }> {
  const out: Array<{ group: string; items: EndgameDef[] }> = [];
  for (const e of ENDGAMES) {
    let g = out.find((x) => x.group === e.group);
    if (!g) out.push((g = { group: e.group, items: [] }));
    g.items.push(e);
  }
  return out;
}

const clamp = (v: number) => Math.max(-CP_CAP, Math.min(CP_CAP, v));

/**
 * Compara la evaluación (en centipeones, perspectiva del usuario) antes y después de su jugada.
 * "slipped" = soltó la victoria o cayó a una posición perdida.
 */
export function judgeEndgameMove(goal: 'win' | 'draw', prevCp: number, nowCp: number): 'ok' | 'slipped' {
  const prev = clamp(prevCp);
  const now = clamp(nowCp);
  if (prev - now >= 250) return 'slipped';
  if (goal === 'win') return prev >= 100 && now < 100 ? 'slipped' : 'ok';
  return prev > -250 && now <= -250 ? 'slipped' : 'ok';
}
