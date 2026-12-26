import { useEffect, useMemo, useState } from 'react';
import { drillCards, repStats, type Repertoire, type Side } from '@ajedrez/core';
import { useOpenings, useRepertoires } from '../openingsStore';
import { useStore } from '../store';
import { DrillSession } from '../components/DrillSession';
import { Explorer } from '../components/Explorer';
import { AddLineDialog } from '../components/AddLineDialog';

type Mode = { k: 'home' } | { k: 'drill'; side: Side } | { k: 'explore'; side: Side };

export default function OpeningsView() {
  const reps = useRepertoires();
  const [mode, setMode] = useState<Mode>({ k: 'home' });
  const [adding, setAdding] = useState(false);
  const ensureEco = useStore((s) => s.ensureEco);
  useEffect(() => { ensureEco(); }, [ensureEco]);

  if (mode.k === 'drill') return <DrillSession rep={reps[mode.side]} onExit={() => setMode({ k: 'home' })} />;
  if (mode.k === 'explore') return <Explorer rep={reps[mode.side]} onExit={() => setMode({ k: 'home' })} />;

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1000px] flex-col gap-5 p-5">
        <header className="flex flex-wrap items-center gap-2">
          <div className="mr-auto">
            <h1 className="text-xl font-extrabold tracking-tight">Aperturas</h1>
            <p className="text-xs text-muted">Memorizá tu repertorio con repetición espaciada (FSRS): cada jugada vuelve justo antes de que la olvides.</p>
          </div>
          <button className="btn btn-primary" onClick={() => setAdding(true)}>+ Añadir línea</button>
        </header>

        <div className="grid gap-4 md:grid-cols-2">
          <RepCard rep={reps.w} onDrill={() => setMode({ k: 'drill', side: 'w' })} onExplore={() => setMode({ k: 'explore', side: 'w' })} />
          <RepCard rep={reps.b} onDrill={() => setMode({ k: 'drill', side: 'b' })} onExplore={() => setMode({ k: 'explore', side: 'b' })} />
        </div>

        <Settings />

        <section className="card p-4 text-sm leading-relaxed text-muted">
          <h2 className="mb-1 font-bold text-ink">Sobre el repertorio inicial</h2>
          Es una propuesta sólida y corta (blancas con 1.e4; negras con 1…e5 y gambito de dama declinado) que incluye trampas y desvíos típicos.
          Es un punto de partida: explorá el árbol y añadí tus propias líneas con “Añadir línea” o desde el tablero de análisis.
        </section>
      </div>
      {adding && <AddLineDialog initialSide="w" onClose={() => setAdding(false)} />}
    </main>
  );
}

function RepCard({ rep, onDrill, onExplore }: { rep: Repertoire; onDrill: () => void; onExplore: () => void }) {
  const states = useOpenings((s) => s.cards);
  const newPer = useOpenings((s) => s.newPerSession);
  const resetProgress = useOpenings((s) => s.resetProgress);
  const cards = useMemo(() => drillCards(rep), [rep]);
  const st = repStats(cards, states, Date.now());
  const todo = st.due + Math.min(st.fresh, newPer);
  const learnedPct = st.total ? (st.learned / st.total) * 100 : 0;
  const seenPct = st.total ? ((st.total - st.fresh) / st.total) * 100 : 0;

  return (
    <section className="card flex flex-col gap-4 p-5">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-xl text-2xl" style={{ background: rep.side === 'w' ? '#f1f1f0' : '#262421', color: rep.side === 'w' ? '#262421' : '#f1f1f0', boxShadow: '0 0 0 1px var(--border)' }}>♞</span>
        <div>
          <h2 className="text-base font-extrabold">{rep.side === 'w' ? 'Con blancas' : 'Con negras'}</h2>
          <p className="text-xs text-muted">{rep.lines.length} líneas · {st.total} jugadas para memorizar</p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <Mini label="Nuevas" value={st.fresh} />
        <Mini label="Para repasar" value={st.due} accent={st.due > 0} />
        <Mini label="Dominadas" value={st.learned} />
      </div>

      <div>
        <div className="relative h-2 overflow-hidden rounded-full bg-surface-3" title="Vistas y dominadas">
          <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${seenPct}%`, background: 'color-mix(in srgb, var(--accent) 40%, transparent)' }} />
          <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${learnedPct}%` }} />
        </div>
        <p className="mt-1 text-xs text-muted">{Math.round(seenPct)}% visto · {Math.round(learnedPct)}% dominado</p>
      </div>

      {rep.issues.length > 0 && (
        <p className="rounded-lg bg-surface-2 p-2 text-xs text-[var(--c-blunder)]">Hay líneas con errores: {rep.issues[0]}</p>
      )}

      <div className="mt-auto flex flex-wrap gap-2">
        <button className="btn btn-primary flex-1" onClick={onDrill} disabled={todo === 0}>
          {todo === 0 ? 'Todo al día' : `Entrenar (${todo})`}
        </button>
        <button className="btn" onClick={onExplore}>Explorar</button>
        <button
          className="btn border-transparent bg-transparent text-xs text-muted"
          onClick={() => { if (window.confirm('¿Reiniciar todo el progreso de este repertorio?')) resetProgress(rep.side); }}
          disabled={st.fresh === st.total}
        >
          Reiniciar
        </button>
      </div>
    </section>
  );
}

function Mini({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="rounded-lg bg-surface-2 py-2">
      <p className="tabular text-xl font-extrabold" style={accent ? { color: 'var(--accent)' } : undefined}>{value}</p>
      <p className="text-[11px] text-muted">{label}</p>
    </div>
  );
}

function Settings() {
  const n = useOpenings((s) => s.newPerSession);
  const set = useOpenings((s) => s.setNewPerSession);
  return (
    <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <h2 className="text-sm font-bold">Tarjetas nuevas por sesión</h2>
        <p className="text-xs text-muted">Menos es mejor al principio: lo nuevo se suma a los repasos de cada día.</p>
      </div>
      <select value={n} onChange={(e) => set(Number(e.target.value))} className="rounded-md border border-line bg-surface-2 px-3 py-1.5">
        {[5, 10, 15, 20, 30].map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    </section>
  );
}
