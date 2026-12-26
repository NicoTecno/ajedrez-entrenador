import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { DrawShape } from 'chessground/draw';
import {
  AREAS, THEME_BY_KEY, formatPath, pickPuzzle, solutionSan, startPuzzle, themesOfArea, judgeMove,
  type Area, type Puzzle,
} from '@ajedrez/core';
import { Board } from './Board';
import { dueFailedIds, useTactics, type Outcome } from '../tacticsStore';

export type SessionSpec = { kind: 'theme'; theme: string } | { kind: 'area'; area: Area } | { kind: 'review' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function PuzzleSession({ spec, all, onExit }: { spec: SessionSpec; all: Puzzle[] | null; onExit: () => void }) {
  const rating = useTactics((s) => s.rating);
  const [seq, setSeq] = useState(0);

  const title = spec.kind === 'theme' ? THEME_BY_KEY[spec.theme]?.label : spec.kind === 'area' ? `Mezcla: ${AREAS.find((a) => a.key === spec.area)?.label}` : 'Repaso de fallados';

  // Conjunto de puzzles de esta sesión.
  const pool = useMemo(() => {
    if (!all) return [];
    if (spec.kind === 'theme') return all.filter((p) => p.themes.includes(spec.theme));
    if (spec.kind === 'area') {
      const keys = new Set(themesOfArea(spec.area).map((t) => t.key));
      return all.filter((p) => p.themes.some((t) => keys.has(t)));
    }
    const due = new Set(dueFailedIds(useTactics.getState().failed));
    return all.filter((p) => due.has(p.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, spec]);

  // Puzzle actual: se elige al cargar y al pedir "siguiente".
  const puzzle = useMemo(() => {
    if (pool.length === 0) return undefined;
    const { solvedIds, rating: r } = useTactics.getState();
    const exclude = new Set(solvedIds);
    if (spec.kind === 'review') {
      const failedNow = dueFailedIds(useTactics.getState().failed);
      const cand = pool.filter((p) => failedNow.includes(p.id));
      return cand[0] ?? undefined;
    }
    return pickPuzzle(pool, r, exclude);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, seq]);

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1280px] flex-col gap-3 p-5">
        <header className="flex items-center gap-3">
          <button className="btn shrink-0" onClick={onExit}>← Salir</button>
          <h1 className="mr-auto min-w-0 truncate text-xl font-extrabold tracking-tight">{title}</h1>
          <span className="chip tabular shrink-0 whitespace-nowrap">{rating}</span>
        </header>
        {!all ? (
          <p className="p-6 text-sm text-muted">Cargando puzzles…</p>
        ) : !puzzle ? (
          <div className="card mx-auto mt-8 max-w-md p-8 text-center">
            <p className="text-3xl">🎉</p>
            <h2 className="mt-2 text-lg font-extrabold">{spec.kind === 'review' ? 'Nada para repasar' : 'No hay puzzles disponibles'}</h2>
            <button className="btn btn-primary mt-4" onClick={onExit}>Volver</button>
          </div>
        ) : (
          <PuzzleBoard key={`${puzzle.id}:${seq}`} puzzle={puzzle} review={spec.kind === 'review'} onNext={() => setSeq((s) => s + 1)} />
        )}
      </div>
    </main>
  );
}

type Phase = 'setup' | 'playing' | 'solved';

function PuzzleBoard({ puzzle, review, onNext }: { puzzle: Puzzle; review: boolean; onNext: () => void }) {
  const record = useTactics((s) => s.record);
  const start = useMemo(() => startPuzzle(puzzle), [puzzle]);
  const [fen, setFen] = useState(puzzle.fen);
  const [lastMove, setLastMove] = useState<string | undefined>();
  const [phase, setPhase] = useState<Phase>('setup');
  const [step, setStep] = useState(1);
  const [revision, setRevision] = useState(0);
  const [hint, setHint] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'bad' | 'info' } | null>(null);
  const [result, setResult] = useState<{ outcome: Outcome; delta: number; rating: number } | null>(null);
  const [showSolution, setShowSolution] = useState(false);
  const recorded = useRef<Outcome | null>(null);
  const alive = useRef(true);
  const busy = useRef(false);
  const hinted = useRef(false); // si alguna vez pediste pista en este puzzle

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // Animación inicial: el rival juega la primera jugada.
  useEffect(() => {
    const t = setTimeout(() => {
      if (!alive.current) return;
      setFen(start.fen);
      setLastMove(start.setupMove);
      setPhase('playing');
    }, 550);
    return () => clearTimeout(t);
  }, [start]);

  const finish = useCallback((outcome: Outcome) => {
    if (recorded.current) return;
    recorded.current = outcome;
    const r = record(puzzle, outcome);
    setResult({ outcome, ...r });
  }, [record, puzzle]);

  const handleMove = (from: string, to: string) => {
    if (phase !== 'playing' || busy.current) return;
    const v = judgeMove(puzzle, step, fen, from, to);
    if (v.kind === 'wrong') {
      finish('failed'); // el primer error cuenta como fallo (el puzzle sigue jugable)
      setMsg({ text: 'Esa no es. Probá otra jugada.', tone: 'bad' });
      setRevision((r) => r + 1);
      return;
    }
    busy.current = true;
    setFen(v.fenAfter);
    setLastMove(v.uci);
    setHint(false);
    setMsg(null);
    if (v.solved) {
      if (!recorded.current) finish(hinted.current ? 'assisted' : 'solved');
      setPhase('solved');
      setMsg({ text: recorded.current === 'failed' ? 'Resuelto, aunque con errores.' : '¡Puzzle resuelto!', tone: recorded.current === 'failed' ? 'info' : 'ok' });
      busy.current = false;
      return;
    }
    const reply = v.reply!;
    setMsg({ text: 'Bien. Seguí…', tone: 'ok' });
    setTimeout(() => {
      if (!alive.current) return;
      setFen(reply.fenAfter);
      setLastMove(reply.uci);
      setStep((s) => s + 2);
      setMsg(null);
      busy.current = false;
    }, 450);
  };

  const hintShape: DrawShape[] = hint && phase === 'playing'
    ? [{ orig: puzzle.moves[step]!.slice(0, 2) as DrawShape['orig'], brush: 'yellow' }]
    : [];

  const playSolution = async () => {
    if (busy.current || phase === 'solved') return;
    finish('failed');
    busy.current = true;
    setShowSolution(true);
    const c = new Chess(fen);
    for (let i = step; i < puzzle.moves.length; i++) {
      await sleep(750);
      if (!alive.current) return;
      const u = puzzle.moves[i]!;
      c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      setFen(c.fen());
      setLastMove(u);
    }
    setPhase('solved');
    setMsg({ text: 'Esta era la solución.', tone: 'info' });
    busy.current = false;
  };

  useEffect(() => {
    if (phase !== 'solved') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter') onNext(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, onNext]);

  const side = start.orientation === 'w' ? 'blancas' : 'negras';
  const themeLabels = puzzle.themes.map((t) => THEME_BY_KEY[t]?.label).filter(Boolean) as string[];
  const solved = phase === 'solved';
  const sol = useMemo(() => (solved || showSolution ? formatPath(solutionSan(puzzle)) : ''), [solved, showSolution, puzzle]);

  return (
    <div className="main-grid flex items-start gap-5">
      <section aria-label="Tablero">
        <div className="board-area" style={{ height: 'var(--board)' }}>
          <Board fen={fen} orientation={start.orientation} lastMove={lastMove} shapes={hintShape} onMove={handleMove} locked={phase !== 'playing'} revision={revision} />
        </div>
      </section>

      <aside className="right-panel flex flex-col gap-3">
        <section className="card p-4" aria-live="polite">
          <div className="flex items-center gap-2">
            <span className="chip" style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}>{review ? 'Repaso' : 'Puzzle'}</span>
            <span className="tabular text-sm text-muted">Dificultad {puzzle.rating}</span>
          </div>
          <p className="mt-3 text-base font-extrabold">
            {phase === 'setup' ? 'El rival está jugando…' : solved ? 'Terminado' : `Juegan las ${side}. Encontrá la mejor jugada.`}
          </p>
          {msg && (
            <p className="mt-2 text-sm font-semibold" style={{ color: msg.tone === 'bad' ? 'var(--c-blunder)' : msg.tone === 'ok' ? 'var(--accent)' : 'var(--text-muted)' }}>{msg.text}</p>
          )}
          {result && (
            <p className="mt-2 text-sm text-muted">
              {result.outcome === 'assisted' ? 'Con pista: no cambia tu rating.' : <>Rating <b className="tabular text-ink">{result.rating}</b> <span className="tabular" style={{ color: result.delta >= 0 ? 'var(--accent)' : 'var(--c-blunder)' }}>({result.delta >= 0 ? '+' : ''}{result.delta})</span></>}
            </p>
          )}
          {!solved && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn" disabled={phase !== 'playing' || hint} onClick={() => { hinted.current = true; setHint(true); }}>Pista</button>
              <button className="btn" disabled={phase !== 'playing'} onClick={playSolution}>Ver solución</button>
            </div>
          )}
          {solved && (
            <div className="mt-4 flex flex-col gap-3">
              {sol && <p className="text-sm leading-relaxed text-muted"><b className="text-ink">Solución:</b> {sol}</p>}
              <div className="flex items-center gap-3">
                <button className="btn btn-primary" autoFocus onClick={onNext}>Siguiente <span className="kbd">Enter</span></button>
                <a className="text-xs text-muted underline" href={`https://lichess.org/training/${puzzle.id}`} target="_blank" rel="noreferrer">Ver en Lichess</a>
              </div>
            </div>
          )}
        </section>

        {solved && themeLabels.length > 0 && (
          <section className="card p-4">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Motivos del puzzle</h2>
            <div className="flex flex-wrap gap-1.5">
              {themeLabels.map((l) => <span key={l} className="chip">{l}</span>)}
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}
