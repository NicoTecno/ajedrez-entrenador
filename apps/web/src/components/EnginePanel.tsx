import { scoreToCp, type PositionAnalysis } from '@ajedrez/core';
import { formatScore, pvToSan } from '../lib/game';
import { useStore } from '../store';

interface Props { analysis: PositionAnalysis | null; done: boolean; gameOver: string | null }

export function EnginePanel({ analysis, done, gameOver }: Props) {
  const multipv = useStore((s) => s.multipv);
  const depth = useStore((s) => s.liveDepth);
  const showArrows = useStore((s) => s.showArrows);
  const setPref = useStore((s) => s.setPref);

  return (
    <section className="card shrink-0 overflow-hidden">
      <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="dot" style={{ background: gameOver ? 'var(--text-muted)' : done ? 'var(--accent)' : '#f7c631' }} />
          <h2 className="text-[13px] font-bold">Stockfish 19</h2>
          <span className="tabular text-xs text-muted">
            {gameOver ? '' : analysis ? `prof. ${analysis.depth}/${depth}` : 'iniciando…'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {[1, 3, 5].map((n) => (
            <button
              key={n}
              onClick={() => setPref('multipv', n)}
              className="rounded-md px-2 py-1 text-xs font-bold transition-colors"
              style={n === multipv ? { background: 'var(--accent)', color: 'var(--accent-contrast)' } : { background: 'var(--surface-2)', color: 'var(--text-muted)' }}
              title={`Mostrar ${n} línea${n > 1 ? 's' : ''}`}
              aria-pressed={n === multipv}
            >
              {n}
            </button>
          ))}
          <label className="ml-2 flex cursor-pointer items-center gap-1.5 text-xs text-muted" title="Mostrar flechas con las mejores jugadas">
            <input type="checkbox" className="accent-[var(--accent)]" checked={showArrows} onChange={(e) => setPref('showArrows', e.target.checked)} />
            Flechas
          </label>
        </div>
      </header>
      <div className="divide-y divide-line">
        {gameOver && <p className="px-3 py-3 text-sm font-semibold">{gameOver}</p>}
        {!gameOver && !analysis && <p className="px-3 py-3 text-sm text-muted">Calculando…</p>}
        {!gameOver && analysis?.lines.map((l) => {
          const sign = analysis.fen.split(' ')[1] === 'b' ? -1 : 1;
          const mate = l.score.mate ? l.score.mate * sign : null;
          const cp = scoreToCp(l.score) * sign;
          const label = formatScore(cp, mate);
          return (
            <div key={l.multipv} className="flex items-start gap-3 px-3 py-2">
              <span
                className="tabular mt-0.5 w-14 shrink-0 rounded-md px-1.5 py-0.5 text-center text-[13px] font-bold"
                style={cp >= 0 ? { background: '#f1f1f0', color: '#262421' } : { background: '#403d39', color: '#f1f1f0' }}
              >
                {label}
              </span>
              <p className="text-[13px] leading-relaxed text-muted">{pvToSan(analysis.fen, l.pv, 9)}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function describeGameOver(fen: string, chess: { isCheckmate(): boolean; isStalemate(): boolean; isDraw(): boolean; turn(): string }): string | null {
  void fen;
  if (chess.isCheckmate()) return `Jaque mate. Ganan las ${chess.turn() === 'w' ? 'negras' : 'blancas'}.`;
  if (chess.isStalemate()) return 'Tablas por rey ahogado.';
  if (chess.isDraw()) return 'Tablas.';
  return null;
}
