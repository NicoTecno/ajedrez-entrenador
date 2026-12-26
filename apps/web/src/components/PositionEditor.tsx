import { useState } from 'react';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';

const ROLE: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** Dibuja una pieza con los mismos sprites que el tablero (chessground). */
function Piece({ p }: { p: string }) {
  if (p === '.') return null;
  const white = p === p.toUpperCase();
  return (
    <span className="cg-wrap" style={{ position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%' }} aria-hidden>
      <span
        style={{ display: 'contents' }}
        dangerouslySetInnerHTML={{ __html: `<piece class="${ROLE[p.toLowerCase()]} ${white ? 'white' : 'black'}" style="width:100%;height:100%;transform:none"></piece>` }}
      />
    </span>
  );
}

const PALETTE = ['K', 'Q', 'R', 'B', 'N', 'P', 'k', 'q', 'r', 'b', 'n', 'p'];
const NAME: Record<string, string> = { p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey' };
const pieceName = (p: string) => `${NAME[p.toLowerCase()]} ${p === p.toUpperCase() ? 'blanco' : 'negro'}`;

interface Props {
  /** 64 etiquetas, fila 0 = arriba. */
  grid: string[];
  onChange: (grid: string[]) => void;
  /** Casillas (0–63) con poca confianza del reconocedor, para revisar primero. */
  doubtful?: Set<number>;
  /** Tablero visto desde las negras. */
  flipped?: boolean;
}

export function PositionEditor({ grid, onChange, doubtful, flipped = false }: Props) {
  // '.' = borrar · null = sin herramienta (sólo mirar)
  const [tool, setTool] = useState<string | null>(null);
  const cells = Array.from({ length: 64 }, (_, k) => (flipped ? 63 - k : k));

  const paint = (i: number) => {
    if (tool === null) return;
    const next = [...grid];
    next[i] = tool === grid[i] ? '.' : tool; // tocar la misma pieza la borra
    onChange(next);
  };

  const toolBtn = (t: string, label: string, content: React.ReactNode) => (
    <button
      key={t} aria-label={label} title={label} aria-pressed={tool === t} onClick={() => setTool(tool === t ? null : t)}
      className="relative h-11 w-11 rounded-lg border border-line bg-surface-2 transition-colors hover:bg-surface-3"
      style={tool === t ? { boxShadow: '0 0 0 2px var(--accent)' } : undefined}
    >
      {content}
    </button>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="grid overflow-hidden rounded-lg" style={{ gridTemplateColumns: 'repeat(8, 1fr)', width: 'var(--board)', height: 'var(--board)' }} role="grid" aria-label="Posición reconocida">
        {cells.map((i) => {
          const r = Math.floor(i / 8), c = i % 8;
          const dark = (r + c) % 2 === 1;
          const sq = `${'abcdefgh'[c]}${8 - r}`;
          return (
            <button
              key={i} role="gridcell" aria-label={`${sq}: ${grid[i] === '.' ? 'vacía' : pieceName(grid[i]!)}`}
              onClick={() => paint(i)} className="relative"
              style={{ background: dark ? 'var(--sq-dark)' : 'var(--sq-light)', cursor: tool === null ? 'default' : 'pointer', boxShadow: doubtful?.has(i) ? 'inset 0 0 0 3px #f7c631' : undefined }}
            >
              <Piece p={grid[i]!} />
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1.5" role="toolbar" aria-label="Piezas para colocar" style={{ maxWidth: 'var(--board)' }}>
        {PALETTE.map((p) => toolBtn(p, pieceName(p), <Piece p={p} />))}
        {toolBtn('.', 'Borrar pieza', <span className="text-lg font-bold" aria-hidden>✕</span>)}
      </div>
      <p className="text-[11px] text-muted" style={{ maxWidth: 'var(--board)' }}>
        {tool === null ? 'Elegí una pieza (o ✕) y tocá las casillas para corregir. Tocar de nuevo la misma pieza la borra.' : tool === '.' ? 'Borrando: tocá las piezas que sobran.' : `Colocando: ${pieceName(tool)}. Tocá una casilla.`}
      </p>
    </div>
  );
}
