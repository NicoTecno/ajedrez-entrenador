import { Chess } from 'chess.js';
import type { ParsedGame, ParsedMove } from '@ajedrez/core';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function fenAt(game: ParsedGame, ply: number): string {
  return ply <= 0 ? game.startFen : game.moves[ply - 1]!.fenAfter;
}

export function emptyGame(): ParsedGame {
  return { headers: {}, startFen: START_FEN, moves: [] };
}

/** Intenta jugar from→to sobre `fen`. Devuelve null si es ilegal. */
export function tryMove(fen: string, ply: number, from: string, to: string, promotion = 'q'): ParsedMove | null {
  try {
    const c = new Chess(fen);
    const m = c.move({ from, to, promotion });
    return {
      ply: ply + 1,
      color: m.color,
      san: m.san,
      uci: m.from + m.to + (m.promotion ?? ''),
      fenBefore: m.before,
      fenAfter: m.after,
    };
  } catch {
    return null;
  }
}

/** Convierte una variante UCI a SAN con números de jugada: "12. Nf3 Nc6 13. Bb5" */
export function pvToSan(fen: string, pv: string[], maxPlies = 10): string {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const uci of pv.slice(0, maxPlies)) {
    try {
      const wasWhite = c.turn() === 'w';
      const num = c.moveNumber();
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      if (wasWhite) out.push(`${num}. ${m.san}`);
      else out.push(out.length === 0 ? `${num}… ${m.san}` : m.san);
    } catch {
      break;
    }
  }
  return out.join(' ');
}

export function legalDests(fen: string): Map<string, string[]> {
  const c = new Chess(fen);
  const dests = new Map<string, string[]>();
  for (const m of c.moves({ verbose: true })) {
    const arr = dests.get(m.from) ?? [];
    arr.push(m.to);
    dests.set(m.from, arr);
  }
  return dests;
}

export function formatScore(cpWhite: number | null, mateWhite?: number | null): string {
  if (mateWhite) return `${mateWhite > 0 ? '+' : '-'}M${Math.abs(mateWhite)}`;
  if (cpWhite === null) return '…';
  if (Math.abs(cpWhite) >= 9000) return cpWhite > 0 ? '1-0' : '0-1'; // posición terminal (mate)
  const v = cpWhite / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

export function splitPgnGames(text: string): string[] {
  const norm = text.replace(/\r\n/g, '\n').trim();
  if (!norm) return [];
  const parts = norm.split(/\n\s*\n(?=\[Event )/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export const SAMPLE_PGN = `[Event "Ópera de París"]
[Site "París"]
[Date "1858.??.??"]
[White "Paul Morphy"]
[Black "Duque de Brunswick y Conde Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;
