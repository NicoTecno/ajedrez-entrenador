import { useEffect, useRef } from 'react';
import type { MoveReview, ParsedMove } from '@ajedrez/core';
import { classColor, CLASS_SYMBOL } from '../lib/labels';

interface Props {
  moves: ParsedMove[];
  ply: number;
  reviews?: MoveReview[];
  onSelect: (ply: number) => void;
}

export function MoveList({ moves, ply, reviews, onSelect }: Props) {
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => { active.current?.scrollIntoView({ block: 'nearest' }); }, [ply]);

  if (moves.length === 0) {
    return <p className="p-4 text-sm text-muted">Todavía no hay jugadas. Mové una pieza en el tablero o importá una partida en PGN.</p>;
  }
  const rows: Array<[ParsedMove, ParsedMove | undefined]> = [];
  for (let i = 0; i < moves.length; i += 2) rows.push([moves[i]!, moves[i + 1]]);

  const cell = (m: ParsedMove | undefined) => {
    if (!m) return <span />;
    const r = reviews?.[m.ply - 1];
    const isActive = m.ply === ply;
    return (
      <button
        ref={isActive ? active : undefined}
        onClick={() => onSelect(m.ply)}
        className="flex items-center gap-1.5 rounded-md px-2 py-1 text-left font-semibold transition-colors hover:bg-surface-3"
        style={isActive ? { background: 'var(--surface-3)', boxShadow: 'inset 0 -2px 0 var(--accent)' } : undefined}
      >
        {r && <span className="dot" style={{ background: classColor(r.cls) }} />}
        <span>{m.san}</span>
        {r && CLASS_SYMBOL[r.cls] && r.cls !== 'best' && (
          <span className="text-xs" style={{ color: classColor(r.cls) }}>{CLASS_SYMBOL[r.cls]}</span>
        )}
      </button>
    );
  };

  return (
    <div className="grid grid-cols-[2.5rem_1fr_1fr] items-center gap-y-0.5 p-2 text-[15px]">
      {rows.map(([w, b], i) => (
        <div key={i} className="contents">
          <span className="tabular pr-1 text-right text-xs text-muted">{i + 1}.</span>
          {cell(w)}
          {cell(b)}
        </div>
      ))}
    </div>
  );
}
