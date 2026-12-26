import { useEffect, useMemo, useState } from 'react';
import type { DrawShape } from 'chessground/draw';
import { Chess } from 'chess.js';
import { dueLabel, formatPath, openingAlong, type RepEdge, type Repertoire } from '@ajedrez/core';
import { Board } from './Board';
import { KindBadge } from './KindBadge';
import { useOpenings } from '../openingsStore';
import { useStore } from '../store';

interface Step { epd: string; edge?: RepEdge }

export function Explorer({ rep, onExit }: { rep: Repertoire; onExit: () => void }) {
  const eco = useStore((s) => s.eco);
  const ensureEco = useStore((s) => s.ensureEco);
  const states = useOpenings((s) => s.cards);
  const removeLine = useOpenings((s) => s.removeLine);
  useEffect(() => { ensureEco(); }, [ensureEco]);

  const [trail, setTrail] = useState<Step[]>([{ epd: rep.root }]);
  const cur = trail[trail.length - 1]!;
  const node = rep.nodes[cur.epd]!;
  const mine = node.turn === rep.side;

  const goBack = () => setTrail((t) => (t.length > 1 ? t.slice(0, -1) : t));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') { e.preventDefault(); goBack(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const opening = useMemo(() => {
    if (!eco) return undefined;
    const c = new Chess();
    const fens = [c.fen()];
    for (const san of node.path) { c.move(san); fens.push(c.fen()); }
    return openingAlong(eco, fens, fens.length - 1);
  }, [eco, node.path]);

  const shapes: DrawShape[] = node.edges.map((e, i) => ({
    orig: e.uci.slice(0, 2) as DrawShape['orig'],
    dest: e.uci.slice(2, 4) as DrawShape['orig'],
    brush: i === 0 ? 'green' : e.kind === 'trap' ? 'red' : 'paleBlue',
    modifiers: { lineWidth: i === 0 ? 11 : 7 },
  }));

  const cardState = mine ? states[`${rep.id}:${node.epd}`] : undefined;
  const status = !mine || node.edges.length === 0 ? null : !cardState ? 'Nueva' : cardState.due <= Date.now() ? 'Pendiente de repaso' : `Próximo repaso ${dueLabel(cardState, Date.now())}`;
  const last = cur.edge;

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1280px] flex-col gap-3 p-5">
        <header className="flex items-center gap-3">
          <button className="btn" onClick={onExit}>← Volver</button>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight">{rep.name}</h1>
            <p className="text-xs text-muted">Explorá el árbol: elegí una jugada para avanzar · ← para retroceder</p>
          </div>
        </header>

        <div className="main-grid flex items-start gap-5">
          <section aria-label="Tablero">
            <div className="board-area" style={{ height: 'var(--board)' }}>
              <Board fen={node.fen} orientation={rep.side} lastMove={last?.uci} shapes={shapes} locked />
            </div>
          </section>

          <aside className="right-panel flex flex-col gap-3">
            <section className="card p-4">
              {opening && (
                <p className="mb-2 flex items-center gap-2 text-sm">
                  <span className="chip tabular">{opening.eco}</span><span className="font-bold">{opening.name}</span>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1 text-sm">
                <button className="rounded px-1.5 py-0.5 font-semibold text-muted hover:bg-surface-3" onClick={() => setTrail([trail[0]!])}>Inicio</button>
                {trail.slice(1).map((s, i) => (
                  <button
                    key={i} onClick={() => setTrail(trail.slice(0, i + 2))}
                    className="rounded px-1.5 py-0.5 font-semibold hover:bg-surface-3"
                    style={i === trail.length - 2 ? { background: 'var(--surface-3)' } : undefined}
                  >
                    {i % 2 === 0 ? `${i / 2 + 1}. ` : ''}{s.edge!.san}
                  </button>
                ))}
              </div>
              {last?.note && <p className="mt-3 text-sm leading-relaxed text-muted">{last.note}</p>}
            </section>

            <section className="card p-4">
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
                {node.edges.length === 0 ? 'Fin de la línea' : mine ? 'Tu jugada' : 'Respuestas del rival'}
              </h2>
              {status && <p className="mb-2 text-xs text-muted">{status}</p>}
              {node.edges.length === 0 && <p className="text-sm text-muted">No hay más jugadas en el repertorio desde acá. Podés añadir una línea nueva.</p>}
              <ul className="flex flex-col gap-1">
                {node.edges.map((e) => (
                  <li key={e.uci}>
                    <button
                      onClick={() => setTrail([...trail, { epd: e.to, edge: e }])}
                      className="flex w-full flex-col items-start gap-0.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-surface-3"
                    >
                      <span className="flex items-center gap-2 font-bold">
                        {e.san}{e.kind !== 'main' && <KindBadge kind={e.kind} />}
                      </span>
                      {e.note && <span className="text-sm text-muted">{e.note}</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {trail.length > 1 && <button className="btn mt-3 h-8" onClick={goBack}>← Atrás</button>}
            </section>

            <section className="card p-4">
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Líneas del repertorio ({rep.lines.length})</h2>
              <ul className="flex max-h-56 flex-col gap-0.5 overflow-auto">
                {rep.lines.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 rounded px-2 py-1 text-sm">
                    <span className="truncate" title={formatPath(l.moves.split(/\s+/).slice(0, 8))}>{l.name}</span>
                    {l.custom ? (
                      <button
                        className="text-xs font-semibold text-[var(--c-blunder)] hover:underline"
                        onClick={() => { if (window.confirm(`¿Borrar la línea “${l.name}”?`)) removeLine(l.id); }}
                      >
                        Borrar
                      </button>
                    ) : <span className="chip">Inicial</span>}
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
