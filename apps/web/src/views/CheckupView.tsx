import { useState } from 'react';
import { BOT_LEVELS, botById, type Color } from '@ajedrez/core';
import { CheckupGame, type FinishedGame } from '../components/CheckupGame';
import { CheckupReportView } from '../components/CheckupReportView';
import { useCheckups, type Assist, type HistoryEntry } from '../checkupStore';

type Stage =
  | { kind: 'setup' }
  | { kind: 'playing'; color: Color; levelId: string; assist: Assist; key: number }
  | { kind: 'report'; finished: FinishedGame };

const ASSISTS: Array<{ key: Assist; title: string; desc: string }> = [
  { key: 'none', title: 'Sin ayuda', desc: 'El chequeo real: mide tu nivel sin pistas.' },
  { key: 'hint', title: 'Pista a pedido', desc: 'Primero la pieza, después la jugada. Esa jugada no puntúa.' },
  { key: 'live', title: 'Mejor jugada en vivo', desc: 'Flecha y evaluación en cada turno, para aprender mientras jugás.' },
];

const fmtDate = (t: number) => new Date(t).toLocaleDateString('es-AR', { day: '2-digit', month: 'short' });
const resultText = (e: HistoryEntry) =>
  e.result === '1/2-1/2' ? 'Tablas' : (e.result === '1-0') === (e.color === 'w') ? 'Victoria' : 'Derrota';

export default function CheckupView() {
  const [stage, setStage] = useState<Stage>({ kind: 'setup' });
  const { config, setConfig, history, clear } = useCheckups();

  if (stage.kind === 'playing') {
    return (
      <CheckupGame
        key={stage.key} color={stage.color} levelId={stage.levelId} assist={stage.assist}
        onFinish={(finished) => setStage({ kind: 'report', finished })}
        onExit={() => setStage({ kind: 'setup' })}
      />
    );
  }
  if (stage.kind === 'report') {
    const f = stage.finished;
    return (
      <CheckupReportView
        key={f.moves.length + f.reason} finished={f}
        onAgain={() => setStage({ kind: 'playing', color: f.userColor === 'w' ? 'b' : 'w', levelId: f.levelId, assist: config.assist, key: Date.now() })}
        onExit={() => setStage({ kind: 'setup' })}
      />
    );
  }

  const start = () => {
    const color: Color = config.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : config.color;
    setStage({ kind: 'playing', color, levelId: config.levelId, assist: config.assist, key: Date.now() });
  };

  const last = history[0];
  const suggested = last
    ? BOT_LEVELS[Math.max(0, Math.min(BOT_LEVELS.length - 1, BOT_LEVELS.findIndex((b) => b.id === last.levelId) + (last.levelHint === 'up' ? 1 : last.levelHint === 'down' ? -1 : 0)))]?.id
    : undefined;

  const scored = history.filter((h) => h.accuracy !== null);
  const avg = scored.length ? scored.reduce((s, h) => s + h.accuracy!, 0) / scored.length : null;
  const wins = history.filter((h) => resultText(h) === 'Victoria').length;
  const draws = history.filter((h) => resultText(h) === 'Tablas').length;

  const chip = (active: boolean) => (active
    ? { background: 'var(--accent)', color: 'var(--accent-contrast)', borderColor: 'transparent' }
    : undefined);

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1000px] flex-col gap-5 p-5">
        <header>
          <h1 className="text-xl font-extrabold tracking-tight">Chequeo</h1>
          <p className="text-xs text-muted">Jugá una partida contra Stockfish y recibí un informe: precisión, errores por fase y qué entrenar.</p>
        </header>

        <section className="card flex flex-col gap-3 p-4">
          <h2 className="text-sm font-bold">Tu color</h2>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color">
            {([['w', 'Blancas'], ['random', 'Al azar'], ['b', 'Negras']] as const).map(([k, label]) => (
              <button key={k} role="radio" aria-checked={config.color === k} className="btn" style={chip(config.color === k)} onClick={() => setConfig({ color: k })}>{label}</button>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-bold">Rival</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label="Nivel del rival">
            {BOT_LEVELS.map((b) => {
              const on = config.levelId === b.id;
              return (
                <button
                  key={b.id} role="radio" aria-checked={on} onClick={() => setConfig({ levelId: b.id })}
                  className="card flex flex-col gap-1 p-4 text-left transition-colors hover:bg-surface-2"
                  style={on ? { boxShadow: '0 0 0 2px var(--accent)' } : undefined}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-bold">{b.name}</span>
                    <span className="tabular text-xs text-muted">≈ {b.elo >= 3000 ? '3000+' : b.elo}</span>
                  </span>
                  <span className="text-xs leading-snug text-muted">{b.blurb}</span>
                  {suggested === b.id && <span className="chip mt-1 self-start" style={{ background: 'color-mix(in srgb, var(--accent) 20%, transparent)', color: 'var(--accent)' }}>Sugerido</span>}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-muted">El Elo es una referencia aproximada: es Stockfish con la fuerza recortada, no una medición de rating humano.</p>
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-bold">Ayuda</h2>
          <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Ayuda">
            {ASSISTS.map((a) => (
              <button
                key={a.key} role="radio" aria-checked={config.assist === a.key} onClick={() => setConfig({ assist: a.key })}
                className="card flex flex-col gap-1 p-4 text-left transition-colors hover:bg-surface-2"
                style={config.assist === a.key ? { boxShadow: '0 0 0 2px var(--accent)' } : undefined}
              >
                <span className="font-bold">{a.title}</span>
                <span className="text-xs leading-snug text-muted">{a.desc}</span>
              </button>
            ))}
          </div>
        </section>

        <div>
          <button className="btn btn-primary" onClick={start}>Empezar partida contra {botById(config.levelId).name}</button>
        </div>

        <section className="card p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold">Tus chequeos</h2>
            {history.length > 0 && <button className="text-xs text-muted underline" onClick={() => { if (confirm('¿Borrar todo el historial de chequeos?')) clear(); }}>Borrar historial</button>}
          </div>
          {history.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Todavía no jugaste ninguno. Tu primera partida arma el punto de partida.</p>
          ) : (
            <>
              <p className="mt-1 text-xs text-muted">
                {history.length} partida{history.length > 1 ? 's' : ''} · {wins} ganada{wins === 1 ? '' : 's'} · {draws} tabla{draws === 1 ? '' : 's'}
                {avg !== null && <> · precisión media <b className="text-ink">{avg.toFixed(0)}%</b></>}
              </p>
              <table className="mt-3 w-full text-sm">
                <thead><tr className="text-left text-xs text-muted"><th className="pb-1 font-semibold">Fecha</th><th className="pb-1 font-semibold">Rival</th><th className="pb-1 font-semibold">Resultado</th><th className="pb-1 text-right font-semibold">Precisión</th></tr></thead>
                <tbody>
                  {history.slice(0, 10).map((h) => (
                    <tr key={h.id} className="border-t border-line">
                      <td className="py-1.5 text-muted">{fmtDate(h.date)}</td>
                      <td className="py-1.5">{botById(h.levelId).name}{h.opening && <span className="ml-2 text-xs text-muted">{h.opening}</span>}</td>
                      <td className="py-1.5 font-semibold" style={{ color: resultText(h) === 'Victoria' ? 'var(--accent)' : resultText(h) === 'Derrota' ? 'var(--c-blunder)' : undefined }}>{resultText(h)}</td>
                      <td className="tabular py-1.5 text-right">{h.accuracy === null ? '—' : `${h.accuracy.toFixed(0)}%`}{h.assisted > 0 && <span className="ml-1 text-xs text-muted" title="Jugadas con ayuda">+{h.assisted}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
