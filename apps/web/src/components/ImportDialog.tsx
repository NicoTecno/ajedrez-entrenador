import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { splitPgnGames, SAMPLE_PGN } from '../lib/game';
import { IconClose, IconUpload } from './Icons';

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const loadPgn = useStore((s) => s.loadPgn);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [games, setGames] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = (pgn: string) => {
    const err = loadPgn(pgn);
    if (err) setError(`No pude leer el PGN: ${err}`);
    else onClose();
  };

  const process = (raw: string) => {
    setError(null);
    const parts = splitPgnGames(raw);
    if (parts.length === 0) { setError('Pegá o cargá un PGN primero.'); return; }
    if (parts.length === 1) submit(parts[0]!);
    else setGames(parts);
  };

  const title = (g: string, i: number) => {
    const w = /\[White "([^"]*)"\]/.exec(g)?.[1] ?? '?';
    const b = /\[Black "([^"]*)"\]/.exec(g)?.[1] ?? '?';
    const r = /\[Result "([^"]*)"\]/.exec(g)?.[1] ?? '';
    return `${i + 1}. ${w} – ${b} ${r}`;
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Importar partida" className="card w-full max-w-xl p-5" style={{ boxShadow: 'var(--shadow)' }}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-extrabold">Importar partida</h2>
          <button className="btn btn-icon border-transparent bg-transparent" onClick={onClose} aria-label="Cerrar"><IconClose /></button>
        </div>

        {games.length > 0 ? (
          <>
            <p className="mb-2 text-sm text-muted">El archivo tiene {games.length} partidas. Elegí una:</p>
            <ul className="flex max-h-72 flex-col gap-1 overflow-auto">
              {games.map((g, i) => (
                <li key={i}><button className="w-full rounded-md px-3 py-2 text-left font-semibold transition-colors hover:bg-surface-3" onClick={() => submit(g)}>{title(g, i)}</button></li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <textarea
              autoFocus value={text} onChange={(e) => setText(e.target.value)}
              placeholder={'Pegá acá el PGN…\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6'}
              className="h-56 w-full resize-none rounded-lg border border-line bg-surface-2 p-3 font-mono text-[13px] outline-none focus:border-accent"
            />
            {error && <p className="mt-2 text-sm text-[var(--c-blunder)]">{error}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                ref={fileRef} type="file" accept=".pgn,.txt" hidden
                onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const t = await f.text(); setText(t); process(t); } e.target.value = ''; }}
              />
              <button className="btn" onClick={() => fileRef.current?.click()}><IconUpload /> Cargar archivo .pgn</button>
              <button className="btn" onClick={() => { setText(SAMPLE_PGN); setError(null); }}>Partida de ejemplo</button>
              <button className="btn btn-primary ml-auto" onClick={() => process(text)}>Importar</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
