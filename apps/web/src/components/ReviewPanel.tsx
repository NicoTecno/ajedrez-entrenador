import { useStore } from '../store';
import { CLASS_LABEL, CLASS_ORDER, classColor } from '../lib/labels';
import { EvalGraph } from './EvalGraph';
import type { SideSummary } from '@ajedrez/core';

function Side({ title, s }: { title: string; s: SideSummary }) {
  return (
    <div className="rounded-lg bg-surface-2 p-3">
      <p className="truncate text-xs font-semibold text-muted">{title}</p>
      <p className="tabular mt-1 text-2xl font-extrabold leading-none">{s.accuracy.toFixed(1)}<span className="text-sm font-bold text-muted">%</span></p>
      <p className="mt-1 text-xs text-muted">Precisión · ACPL <span className="tabular font-bold text-ink">{s.acpl.toFixed(0)}</span></p>
    </div>
  );
}

export function ReviewPanel() {
  const review = useStore((s) => s.review);
  const game = useStore((s) => s.game);
  const ply = useStore((s) => s.ply);
  const setPly = useStore((s) => s.setPly);
  const runReview = useStore((s) => s.runReview);
  const depth = useStore((s) => s.reviewDepth);
  const setPref = useStore((s) => s.setPref);
  const hasMoves = game.moves.length > 0;

  if (review.status !== 'done' || !review.result) {
    return (
      <div className="flex flex-col items-start gap-3 p-4">
        <h3 className="text-base font-bold">Revisión de la partida</h3>
        <p className="text-sm leading-relaxed text-muted">
          Stockfish evalúa cada posición y clasifica tus jugadas según cuánta probabilidad de ganar se pierde. Obtenés precisión, ACPL y los errores principales.
        </p>
        <label className="flex items-center gap-2 text-xs text-muted">
          Profundidad
          <select
            value={depth}
            onChange={(e) => setPref('reviewDepth', Number(e.target.value))}
            className="rounded-md border border-line bg-surface-2 px-2 py-1 text-ink"
            disabled={review.status === 'running'}
          >
            <option value={10}>10 · rápida</option>
            <option value={14}>14 · equilibrada</option>
            <option value={18}>18 · profunda</option>
          </select>
        </label>
        {review.status === 'running' ? (
          <div className="w-full">
            <div className="h-2 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${review.progress * 100}%` }} />
            </div>
            <p className="tabular mt-2 text-xs text-muted">Analizando… {Math.round(review.progress * 100)}%</p>
          </div>
        ) : (
          <button className="btn btn-primary" disabled={!hasMoves} onClick={() => runReview()}>
            Revisar partida
          </button>
        )}
        {review.status === 'error' && <p className="text-sm text-[var(--c-blunder)]">Error en la revisión: {review.error}</p>}
        {!hasMoves && <p className="text-xs text-muted">Necesitás al menos una jugada.</p>}
      </div>
    );
  }

  const r = review.result;
  const w = game.headers.White || 'Blancas';
  const b = game.headers.Black || 'Negras';
  const errors = r.moves.filter((m) => m.cls === 'blunder' || m.cls === 'mistake').sort((a, c) => c.winLoss - a.winLoss).slice(0, 6);
  const cur = ply > 0 ? r.moves[ply - 1] : undefined;

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="grid grid-cols-2 gap-3">
        <Side title={`Blancas · ${w}`} s={r.white} />
        <Side title={`Negras · ${b}`} s={r.black} />
      </div>
      <EvalGraph analyses={review.analyses} ply={ply} onSelect={setPly} />

      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted"><th className="pb-1 font-semibold">Jugadas</th><th className="pb-1 text-center font-semibold">B</th><th className="pb-1 text-center font-semibold">N</th></tr>
        </thead>
        <tbody>
          {CLASS_ORDER.map((c) => (
            <tr key={c}>
              <td className="py-0.5"><span className="inline-flex items-center gap-2"><span className="dot" style={{ background: classColor(c) }} />{CLASS_LABEL[c]}</span></td>
              <td className="tabular text-center font-bold">{r.white.counts[c]}</td>
              <td className="tabular text-center font-bold">{r.black.counts[c]}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {cur && (cur.cls === 'inaccuracy' || cur.cls === 'mistake' || cur.cls === 'blunder') && (
        <div className="rounded-lg border p-3" style={{ borderColor: classColor(cur.cls), background: 'var(--surface-2)' }}>
          <p className="text-sm font-bold" style={{ color: classColor(cur.cls) }}>
            {cur.san} · {CLASS_LABEL[cur.cls]}
          </p>
          <p className="mt-1 text-sm text-muted">
            Pierde un {cur.winLoss.toFixed(0)}% de probabilidad de ganar{cur.bestSan ? <> y la mejor era <b className="text-ink">{cur.bestSan}</b></> : null}.
          </p>
          <button className="btn mt-2 h-8" onClick={() => setPly(ply - 1)}>Ver posición anterior</button>
        </div>
      )}

      {errors.length > 0 && (
        <div>
          <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">Errores principales</h4>
          <ul className="flex flex-col gap-1">
            {errors.map((m) => (
              <li key={m.ply}>
                <button onClick={() => setPly(m.ply)} className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-3">
                  <span className="flex items-center gap-2 font-semibold">
                    <span className="dot" style={{ background: classColor(m.cls) }} />
                    {Math.ceil(m.ply / 2)}{m.color === 'w' ? '.' : '…'} {m.san}
                  </span>
                  <span className="tabular text-xs text-muted">−{m.winLoss.toFixed(0)}%{m.bestSan ? ` · mejor ${m.bestSan}` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button className="btn" onClick={() => runReview()}>Volver a revisar</button>
    </div>
  );
}
