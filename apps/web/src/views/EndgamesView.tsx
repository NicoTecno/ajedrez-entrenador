import { useState } from 'react';
import { endgameGroups, type EndgameDef } from '@ajedrez/core';
import { useEndgames } from '../endgameStore';
import { EndgameSession } from '../components/EndgameSession';

const LEVEL = ['', 'Básico', 'Intermedio', 'Avanzado'];

export default function EndgamesView() {
  const [sel, setSel] = useState<EndgameDef | null>(null);
  const [attempt, setAttempt] = useState(0);
  const progress = useEndgames((s) => s.progress);
  if (sel) return <EndgameSession key={`${sel.id}:${attempt}`} def={sel} onExit={() => setSel(null)} onRetry={() => setAttempt((a) => a + 1)} />;

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1000px] flex-col gap-5 p-5">
        <header>
          <h1 className="text-xl font-extrabold tracking-tight">Finales</h1>
          <p className="text-xs text-muted">Los finales fundamentales, contra Stockfish a fuerza completa. Cada posición fue verificada con el motor: la ganada es ganada y la de tablas, tablas.</p>
        </header>
        {endgameGroups().map(({ group, items }) => (
          <section key={group} className="flex flex-col gap-3">
            <h2 className="text-xs font-bold uppercase tracking-wide text-muted">{group}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {items.map((e) => {
                const p = progress[e.id];
                return (
                  <button key={e.id} onClick={() => setSel(e)} className="card flex flex-col gap-2 p-4 text-left transition-colors hover:bg-surface-2">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-bold">{e.name}</span>
                      <span className="chip" style={e.goal === 'win' ? { background: 'color-mix(in srgb, var(--accent) 20%, transparent)', color: 'var(--accent)' } : undefined}>
                        {e.goal === 'win' ? 'Ganar' : 'Tablas'}
                      </span>
                    </span>
                    <span className="text-xs leading-snug text-muted">{e.idea}</span>
                    <span className="mt-1 flex items-center justify-between text-[11px] text-muted">
                      <span>{LEVEL[e.level]} · jugás con {e.side === 'w' ? 'blancas' : 'negras'}</span>
                      <span className="tabular">{p ? `${p.successes}/${p.attempts} logrados` : 'sin intentar'}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
