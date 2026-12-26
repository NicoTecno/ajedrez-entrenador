import type { ReactNode } from 'react';
import { useStore, type AnalyzeTab, type View } from '../store';
import { IconCrown, IconAnalyze, IconBook, IconBrain, IconCamera, IconKnight, IconPuzzle, IconSwords } from './Icons';

const items: Array<{ key: string; label: string; icon: ReactNode; view?: View; tab?: AnalyzeTab }> = [
  { key: 'analizar', label: 'Analizar', icon: <IconAnalyze />, view: 'analyze', tab: 'moves' },
  { key: 'aperturas', label: 'Aperturas', icon: <IconBook />, view: 'openings' },
  { key: 'tacticas', label: 'Tácticas', icon: <IconPuzzle />, view: 'tactics' },
  { key: 'finales', label: 'Finales', icon: <IconCrown />, view: 'endgames' },
  { key: 'chequeo', label: 'Chequeo', icon: <IconSwords />, view: 'checkup' },
  { key: 'coach', label: 'Coach', icon: <IconBrain />, view: 'analyze', tab: 'coach' },
  { key: 'escaner', label: 'Escáner', icon: <IconCamera />, view: 'scanner' },
];

export function Rail() {
  const current = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const tab = useStore((s) => s.analyzeTab);
  const setTab = useStore((s) => s.setAnalyzeTab);
  return (
    <nav className="rail flex flex-col items-center gap-1 border-r border-line bg-surface px-2 py-3" aria-label="Secciones">
      <div className="rail-logo mb-3 grid h-10 w-10 place-items-center rounded-xl bg-accent text-accent-ink" title="Ajedrez · Entrenador">
        <IconKnight width={24} height={24} />
      </div>
      {items.map((it) => {
        // Analizar y Coach comparten la vista; los distingue la pestaña del panel.
        const active = it.view === current && (it.tab === undefined || (it.tab === 'coach') === (tab === 'coach'));
        return (
        <button
          key={it.key}
          disabled={!it.view}
          onClick={() => { if (!it.view) return; if (it.tab) setTab(it.tab === 'coach' ? 'coach' : tab === 'coach' ? 'moves' : tab); setView(it.view); }}
          title={it.view ? it.label : `${it.label} · próximamente`}
          aria-current={active ? 'page' : undefined}
          className="flex w-full flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10.5px] font-semibold transition-colors enabled:hover:bg-surface-3 disabled:cursor-not-allowed disabled:opacity-40"
          style={active ? { background: 'var(--surface-3)', color: 'var(--accent)' } : { color: 'var(--text-muted)' }}
        >
          {it.icon}
          {it.label}
        </button>
        );
      })}
    </nav>
  );
}
