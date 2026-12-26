import { useEffect, useRef } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { Chess } from 'chess.js';
import { legalDests } from '../lib/game';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';

interface Props {
  fen: string;
  orientation: 'w' | 'b';
  lastMove?: string; // uci
  shapes: DrawShape[];
  onMove?: (from: string, to: string) => void;
  /** Sin interacción (modo explorar / feedback). */
  locked?: boolean;
  /** Cambiarlo fuerza a restaurar la posición (p. ej. tras una jugada incorrecta). */
  revision?: number;
}

export function Board({ fen, orientation, lastMove, shapes, onMove, locked = false, revision = 0 }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const prevRevision = useRef(revision);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    if (!ref.current) return;
    api.current = Chessground(ref.current, {
      animation: { duration: 180 },
      highlight: { lastMove: true, check: true },
      draggable: { showGhost: true },
      movable: { free: false, showDests: true, events: { after: (o, d) => onMoveRef.current?.(o, d) } },
      drawable: { enabled: true, visible: true },
    });
    return () => { api.current?.destroy(); api.current = null; };
  }, []);

  useEffect(() => {
    const cg = api.current;
    if (!cg) return;
    if (prevRevision.current !== revision) {
      cg.cancelMove(); // limpia selección y arrastre pendientes tras una jugada rechazada
      prevRevision.current = revision;
    }
    const chess = new Chess(fen);
    const turn = chess.turn() === 'w' ? 'white' : 'black';
    const dests = chess.isGameOver() || locked ? new Map() : legalDests(fen);
    cg.set({
      fen,
      orientation: orientation === 'w' ? 'white' : 'black',
      turnColor: turn,
      check: chess.inCheck(),
      lastMove: lastMove ? ([lastMove.slice(0, 2), lastMove.slice(2, 4)] as Key[]) : undefined,
      movable: { color: turn, dests: dests as Map<Key, Key[]> },
      drawable: { autoShapes: shapes },
    });
  }, [fen, orientation, lastMove, shapes, locked, revision]);

  return <div ref={ref} className="board-wrap" />;
}
