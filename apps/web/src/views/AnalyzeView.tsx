import { useEffect, useMemo, useState } from 'react';
import { openingAlong } from '@ajedrez/core';
import { Chess } from 'chess.js';
import type { DrawShape } from 'chessground/draw';
import { Board } from '../components/Board';
import { EvalBar } from '../components/EvalBar';
import { EnginePanel, describeGameOver } from '../components/EnginePanel';
import { MoveList } from '../components/MoveList';
import { ReviewPanel } from '../components/ReviewPanel';
import { CoachPanel } from '../components/CoachPanel';
import { ImportDialog } from '../components/ImportDialog';
import { IconFirst, IconFlip, IconLast, IconMoon, IconNext, IconPlus, IconPrev, IconSun, IconUpload } from '../components/Icons';
import { currentFen, useStore } from '../store';
import { useLiveAnalysis, whiteScore } from '../lib/useLiveAnalysis';

export default function AnalyzeView() {
  const game = useStore((s) => s.game);
  const ply = useStore((s) => s.ply);
  const orientation = useStore((s) => s.orientation);
  const theme = useStore((s) => s.theme);
  const showArrows = useStore((s) => s.showArrows);
  const multipv = useStore((s) => s.multipv);
  const liveDepth = useStore((s) => s.liveDepth);
  const review = useStore((s) => s.review);
  const { setPly, step, flip, playMove, setPref, newGame } = useStore.getState();
  const tab = useStore((s) => s.analyzeTab);
  const setTab = useStore((s) => s.setAnalyzeTab);
  const [importing, setImporting] = useState(false);

  const eco = useStore((s) => s.eco);
  const ensureEco = useStore((s) => s.ensureEco);
  useEffect(() => { ensureEco(); }, [ensureEco]);
  const fens = useMemo(() => [game.startFen, ...game.moves.map((m) => m.fenAfter)], [game]);
  const opening = eco && !game.headers.FEN ? openingAlong(eco, fens, ply) : undefined;

  const fen = currentFen({ game, ply });
  const chess = useMemo(() => new Chess(fen), [fen]);
  const gameOver = describeGameOver(fen, chess);
  const live = useLiveAnalysis(fen, liveDepth, multipv, true);

  // Evaluación para la barra: motor en vivo; si aún no llegó, la de la revisión.
  const evalSource = live.analysis ?? review.analyses[ply] ?? null;
  const score = whiteScore(evalSource);

  const shapes = useMemo<DrawShape[]>(() => {
    if (!showArrows || gameOver || !live.analysis) return [];
    return live.analysis.lines
      .filter((l) => l.pv[0])
      .map((l, i) => ({
        orig: l.pv[0]!.slice(0, 2) as DrawShape['orig'],
        dest: l.pv[0]!.slice(2, 4) as DrawShape['orig'],
        brush: i === 0 ? 'green' : 'paleBlue',
        modifiers: { lineWidth: i === 0 ? 11 : 7 },
      }));
  }, [showArrows, gameOver, live.analysis]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (e.key === 'Home') { e.preventDefault(); setPly(0); }
      else if (e.key === 'End') { e.preventDefault(); setPly(useStore.getState().game.moves.length); }
      else if (e.key.toLowerCase() === 'f') flip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, setPly, flip]);

  const white = game.headers.White || 'Blancas';
  const black = game.headers.Black || 'Negras';
  const top = orientation === 'w' ? { name: black, side: 'b' } : { name: white, side: 'w' };
  const bottom = orientation === 'w' ? { name: white, side: 'w' } : { name: black, side: 'b' };
  const lastMove = ply > 0 ? game.moves[ply - 1]!.uci : undefined;
  const result = game.headers.Result && game.headers.Result !== '*' ? game.headers.Result : null;

  const PlayerBar = ({ p }: { p: { name: string; side: string } }) => (
    <div className="flex h-8 items-center gap-2 px-1 text-sm font-bold">
      <span aria-hidden className="inline-block h-3.5 w-3.5 rounded-[4px]" style={{ background: p.side === 'w' ? '#f1f1f0' : '#111', boxShadow: '0 0 0 1px var(--text-muted)' }} />
      <span className="truncate">{p.name}</span>
    </div>
  );

  return (
    <>
      <main className="app-main min-h-0 overflow-auto">
        <div className="mx-auto flex min-h-full max-w-[1280px] flex-col gap-3 p-5">
          <header className="flex flex-wrap items-center gap-2">
            <div className="mr-auto min-w-0">
              <h1 className="truncate text-xl font-extrabold tracking-tight">
                {game.moves.length > 0 && (game.headers.White || game.headers.Black) ? `${white} – ${black}` : 'Tablero de análisis'}
              </h1>
              <p className="truncate text-xs text-muted">
                {[game.headers.Event, game.headers.Date?.replace(/\.\?\?/g, ''), result].filter((x) => x && x !== '?').join(' · ') || 'Importá una partida o jugá desde cualquier posición'}
              </p>
              {opening && (
                <p className="mt-1 flex items-center gap-2 text-xs">
                  <span className="chip tabular">{opening.eco}</span>
                  <span className="truncate font-semibold">{opening.name}</span>
                </p>
              )}
            </div>
            <button className="btn" onClick={() => setImporting(true)}><IconUpload /> Importar PGN</button>
            <button className="btn" onClick={newGame} title="Empezar una partida nueva"><IconPlus /> Nueva</button>
            <button className="btn btn-icon" onClick={flip} title="Girar tablero (F)" aria-label="Girar tablero"><IconFlip /></button>
            <button
              className="btn btn-icon" onClick={() => setPref('theme', theme === 'dark' ? 'light' : 'dark')}
              title={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'} aria-label="Cambiar tema"
            >
              {theme === 'dark' ? <IconSun /> : <IconMoon />}
            </button>
          </header>

          <div className="main-grid flex items-start gap-5">
            <section className="flex flex-col" aria-label="Tablero">
              <PlayerBar p={top} />
              <div className="board-area" style={{ height: 'var(--board)' }}>
                <EvalBar cp={score?.cp ?? null} mate={score?.mate ?? null} orientation={orientation} />
                <Board fen={fen} orientation={orientation} lastMove={lastMove} shapes={shapes} onMove={playMove} />
              </div>
              <PlayerBar p={bottom} />
            </section>

            <aside className="right-panel flex flex-col gap-3" style={{ height: 'max(calc(var(--board) + 64px), 600px)' }}>
              <EnginePanel analysis={live.analysis} done={live.done} gameOver={gameOver} />
              <section className="card flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="flex border-b border-line" role="tablist">
                  {(['moves', 'review', 'coach'] as const).map((k) => (
                    <button
                      key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                      className="flex-1 px-3 py-2.5 text-[13px] font-bold transition-colors"
                      style={tab === k ? { color: 'var(--text)', boxShadow: 'inset 0 -2px 0 var(--accent)' } : { color: 'var(--text-muted)' }}
                    >
                      {k === 'moves' ? 'Jugadas' : k === 'review' ? 'Revisión' : 'Coach'}
                      {k === 'review' && review.status === 'running' && <span className="ml-1.5 tabular text-xs text-muted">{Math.round(review.progress * 100)}%</span>}
                    </button>
                  ))}
                </div>
                <div className={`min-h-[160px] flex-1 ${tab === 'coach' ? 'overflow-hidden' : 'overflow-auto'}`}>
                  {tab === 'moves'
                    ? <MoveList moves={game.moves} ply={ply} reviews={review.result?.moves} onSelect={setPly} />
                    : tab === 'review' ? <ReviewPanel /> : <CoachPanel analysis={live.analysis} opening={opening} />}
                </div>
                <div className="flex items-center justify-center gap-1 border-t border-line p-2">
                  <button className="btn btn-icon" onClick={() => setPly(0)} disabled={ply === 0} aria-label="Inicio" title="Inicio (Home)"><IconFirst /></button>
                  <button className="btn btn-icon" onClick={() => step(-1)} disabled={ply === 0} aria-label="Anterior" title="Anterior (←)"><IconPrev /></button>
                  <span className="tabular w-20 text-center text-xs text-muted">{ply} / {game.moves.length}</span>
                  <button className="btn btn-icon" onClick={() => step(1)} disabled={ply >= game.moves.length} aria-label="Siguiente" title="Siguiente (→)"><IconNext /></button>
                  <button className="btn btn-icon" onClick={() => setPly(game.moves.length)} disabled={ply >= game.moves.length} aria-label="Final" title="Final (End)"><IconLast /></button>
                </div>
              </section>
            </aside>
          </div>
        </div>
      </main>
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </>
  );
}
