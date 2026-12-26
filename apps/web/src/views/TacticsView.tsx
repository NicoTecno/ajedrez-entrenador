import { useEffect, useState } from 'react';
import { AREAS, THEMES, loadPuzzles, themesOfArea, type Area, type Puzzle } from '@ajedrez/core';
import { dueFailedIds, useTactics } from '../tacticsStore';
import { PuzzleSession, type SessionSpec } from '../components/PuzzleSession';

export default function TacticsView() {
  const [spec, setSpec] = useState<SessionSpec | null>(null);
  const [area, setArea] = useState<Area>('tactica');
  const [all, setAll] = useState<Puzzle[] | null>(null);
  const t = useTactics();
  useEffect(() => { void loadPuzzles().then(setAll); }, []);

  if (spec) return <PuzzleSession spec={spec} all={all} onExit={() => setSpec(null)} />;

  const due = dueFailedIds(t.failed).length;
  const counts = new Map<string, number>();
  if (all) for (const p of all) for (const th of p.themes) counts.set(th, (counts.get(th) ?? 0) + 1);
  const areaInfo = AREAS.find((a) => a.key === area)!;
  const themes = themesOfArea(area);

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1000px] flex-col gap-5 p-5">
        <header className="flex flex-wrap items-center gap-3">
          <div className="mr-auto">
            <h1 className="text-xl font-extrabold tracking-tight">Tácticas</h1>
            <p className="text-xs text-muted">Puzzles reales de Lichess ({all ? all.length.toLocaleString('es') : '…'} seleccionados). La dificultad se adapta a tu rating.</p>
          </div>
          <Stat label="Tu rating" value={t.rating} accent />
          <Stat label="Resueltos" value={t.solvedIds.length} />
          <Stat label="Racha" value={t.streak} />
        </header>

        <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 className="text-sm font-bold">Repaso de puzzles fallados</h2>
            <p className="text-xs text-muted">Los que fallás vuelven con repetición espaciada hasta que los dominás.</p>
          </div>
          <button className="btn btn-primary" disabled={due === 0 || !all} onClick={() => setSpec({ kind: 'review' })}>
            {due === 0 ? 'Nada pendiente' : `Repasar (${due})`}
          </button>
        </section>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Áreas">
          {AREAS.map((a) => (
            <button
              key={a.key} role="tab" aria-selected={a.key === area} onClick={() => setArea(a.key)}
              className="btn"
              style={a.key === area ? { background: 'var(--accent)', color: 'var(--accent-contrast)', borderColor: 'transparent' } : undefined}
            >
              {a.label}
            </button>
          ))}
        </div>

        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted">{areaInfo.desc}</p>
            <button className="btn" disabled={!all} onClick={() => setSpec({ kind: 'area', area })}>Mezcla de {areaInfo.label.toLowerCase()}</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {themes.map((th) => {
              const s = t.stats[th.key];
              const n = counts.get(th.key) ?? 0;
              const pct = s && s.attempts ? Math.round((s.solved / s.attempts) * 100) : null;
              return (
                <button
                  key={th.key} disabled={!all || n === 0} onClick={() => setSpec({ kind: 'theme', theme: th.key })}
                  className="card flex flex-col gap-1 p-4 text-left transition-colors enabled:hover:bg-surface-2 disabled:opacity-50"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-bold">{th.label}</span>
                    <span className="tabular text-xs text-muted">{n ? `${n} puzzles` : '—'}</span>
                  </span>
                  <span className="text-xs leading-snug text-muted">{th.hint}</span>
                  <span className="mt-2 flex items-center gap-2">
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                      <span className="block h-full rounded-full bg-accent" style={{ width: `${pct ?? 0}%` }} />
                    </span>
                    <span className="tabular text-[11px] text-muted">{s ? `${s.solved}/${s.attempts}` : 'sin empezar'}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        <p className="text-[11px] text-muted">Base de puzzles: Lichess (CC0). {THEMES.length} temas disponibles.</p>
      </div>
    </main>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="card min-w-24 px-4 py-2 text-center">
      <p className="tabular text-xl font-extrabold" style={accent ? { color: 'var(--accent)' } : undefined}>{value}</p>
      <p className="text-[11px] text-muted">{label}</p>
    </div>
  );
}
