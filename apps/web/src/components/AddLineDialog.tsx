import { useEffect, useMemo, useState } from 'react';
import { buildRepertoire, drillCards, parseSanTokens, type Side } from '@ajedrez/core';
import { useOpenings } from '../openingsStore';
import { useStore } from '../store';
import { IconClose } from './Icons';

export function AddLineDialog({ initialSide, onClose }: { initialSide: Side; onClose: () => void }) {
  const addLine = useOpenings((s) => s.addLine);
  const game = useStore((s) => s.game);
  const ply = useStore((s) => s.ply);
  const [side, setSide] = useState<Side>(initialSide);
  const [name, setName] = useState('');
  const [moves, setMoves] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const check = useMemo(() => {
    const tokens = parseSanTokens(moves);
    if (tokens.length === 0) return { ok: false, msg: '' };
    const rep = buildRepertoire('tmp', 'tmp', side, [{ id: 't', name: name || 'Línea', side, moves }]);
    if (rep.issues.length) return { ok: false, msg: rep.issues[0]!.replace(/^[^:]*: /, '') };
    const mine = drillCards(rep).length;
    return { ok: true, msg: `${tokens.length} jugadas · ${mine} para memorizar` };
  }, [moves, side, name]);

  const fromGame = () => {
    const sans = game.moves.slice(0, ply).map((m) => m.san);
    setMoves(sans.join(' '));
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Añadir línea" className="card w-full max-w-xl p-5" style={{ boxShadow: 'var(--shadow)' }}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-extrabold">Añadir línea al repertorio</h2>
          <button className="btn btn-icon border-transparent bg-transparent" onClick={onClose} aria-label="Cerrar"><IconClose /></button>
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex gap-2" role="radiogroup" aria-label="Color">
            {(['w', 'b'] as const).map((s) => (
              <button
                key={s} role="radio" aria-checked={side === s} onClick={() => setSide(s)}
                className="btn flex-1"
                style={side === s ? { background: 'var(--accent)', color: 'var(--accent-contrast)', borderColor: 'transparent' } : undefined}
              >
                {s === 'w' ? 'Juego con blancas' : 'Juego con negras'}
              </button>
            ))}
          </div>
          <input
            value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre (ej.: Italiana, línea del Evans)"
            className="h-10 rounded-lg border border-line bg-surface-2 px-3 outline-none focus:border-accent"
          />
          <textarea
            value={moves} onChange={(e) => setMoves(e.target.value)} autoFocus
            placeholder="Jugadas en notación SAN, desde la posición inicial:  e4 e5 Nf3 Nc6 Bb5"
            className="h-28 resize-none rounded-lg border border-line bg-surface-2 p-3 font-mono text-[13px] outline-none focus:border-accent"
          />
          <p className="min-h-5 text-sm" style={{ color: check.ok ? 'var(--accent)' : 'var(--c-blunder)' }}>{check.msg}</p>
          <p className="text-xs text-muted">
            Escribí las jugadas de ambos bandos. Las posiciones donde te toca mover se convierten en tarjetas de repaso.
            Las ramas que ya existan se reutilizan.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn" onClick={fromGame} disabled={ply === 0} title="Copia las jugadas del tablero de análisis hasta la posición actual">
              Usar partida del tablero ({ply})
            </button>
            <button
              className="btn btn-primary ml-auto" disabled={!check.ok}
              onClick={() => { addLine({ name: name.trim() || 'Línea propia', side, moves: moves.trim() }); onClose(); }}
            >
              Guardar línea
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
