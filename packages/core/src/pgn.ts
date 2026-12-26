import { Chess } from 'chess.js';
import type { ParsedGame } from './types';

export function parsePgn(pgn: string): ParsedGame {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const headers = chess.getHeaders() as Record<string, string>;
  const startFen = headers.FEN ?? new Chess().fen();
  const history = chess.history({ verbose: true });
  return {
    headers,
    startFen,
    moves: history.map((m, i) => ({
      ply: i + 1,
      color: m.color,
      san: m.san,
      uci: m.from + m.to + (m.promotion ?? ''),
      fenBefore: m.before,
      fenAfter: m.after,
    })),
  };
}

/** Escribe una partida como PGN (con sus encabezados). */
export function gameToPgn(game: ParsedGame, headers: Record<string, string> = {}): string {
  const standard = new Chess().fen();
  const c = game.startFen === standard ? new Chess() : new Chess(game.startFen);
  const all: Record<string, string> = { ...game.headers, ...headers };
  if (game.startFen !== standard) { all.SetUp = '1'; all.FEN = game.startFen; }
  for (const [k, v] of Object.entries(all)) c.setHeader(k, v);
  for (const m of game.moves) c.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] });
  return c.pgn();
}
