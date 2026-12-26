import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { DrawShape } from 'chessground/draw';
import { botById, botGo, botOptions, gameEnd, shouldBlunder, type Color, type GameResult, type ParsedMove } from '@ajedrez/core';
import { Board } from './Board';
import { EvalBar } from './EvalBar';
import { MoveList } from './MoveList';
import { StockfishEngine } from '../engine/stockfishEngine';
import { START_FEN, tryMove } from '../lib/game';
import { useLiveAnalysis, whiteScore } from '../lib/useLiveAnalysis';
import type { Assist } from '../checkupStore';

export interface FinishedGame {
  moves: ParsedMove[];
  userColor: Color;
  result: GameResult;
  reason: string;
  assistedPlies: number[];
  levelId: string;
}

interface Props {
  color: Color;
  levelId: string;
  assist: Assist;
  onFinish: (g: FinishedGame) => void;
  onExit: () => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function randomLegalMove(fen: string): string | undefined {
  const ms = new Chess(fen).moves({ verbose: true });
  const m = ms[Math.floor(Math.random() * ms.length)];
  return m ? m.from + m.to + (m.promotion ?? '') : undefined;
}

export function CheckupGame({ color, levelId, assist, onFinish, onExit }: Props) {
  const level = botById(levelId);
  const [moves, setMoves] = useState<ParsedMove[]>([]);
  const [thinking, setThinking] = useState(false);
  const [revision, setRevision] = useState(0);
  const [resigned, setResigned] = useState(false);
  const [hint, setHint] = useState(0); // 0 nada · 1 casilla de origen · 2 flecha
  const [confirmResign, setConfirmResign] = useState(false);
  const botEngine = useRef<StockfishEngine | null>(null);
  const assisted = useRef<Set<number>>(new Set());

  const fens = useMemo(() => [START_FEN, ...moves.map((m) => m.fenAfter)], [moves]);
  const fen = fens[fens.length - 1]!;
  const turn = fen.split(' ')[1] as Color;
  const naturalEnd = useMemo(() => gameEnd(fen, fens), [fen, fens]);
  const end = resigned
    ? { over: true, result: (color === 'w' ? '0-1' : '1-0') as GameResult, reason: 'Abandono' }
    : naturalEnd;
  const myTurn = turn === color && !end.over;

  useEffect(() => () => { botEngine.current?.dispose(); botEngine.current = null; }, []);

  // Turno del bot.
  useEffect(() => {
    if (end.over || turn === color) return;
    let cancelled = false;
    setThinking(true);
    void (async () => {
      const t0 = Date.now();
      let uci: string | undefined;
      if (shouldBlunder(level)) uci = randomLegalMove(fen);
      else {
        botEngine.current ??= new StockfishEngine();
        uci = (await botEngine.current.play(fen, { options: botOptions(level), go: botGo(level) })) ?? randomLegalMove(fen);
      }
      await sleep(Math.max(0, 350 - (Date.now() - t0))); // que no parezca instantáneo
      if (cancelled || !uci) return;
      const m = tryMove(fen, fens.length - 1, uci.slice(0, 2), uci.slice(2, 4), uci[4]);
      if (m) setMoves((ms) => [...ms, m]);
      setThinking(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, end.over, turn, color, levelId]);

  const wantsAnalysis = myTurn && (assist === 'live' || (assist === 'hint' && hint > 0));
  const live = useLiveAnalysis(fen, 16, 1, wantsAnalysis);
  const best = live.analysis?.lines[0]?.pv[0];
  const helpVisible = myTurn && ((assist === 'live' && !!best) || (assist === 'hint' && hint > 0 && !!best));

  const handleMove = (from: string, to: string) => {
    if (!myTurn) { setRevision((r) => r + 1); return; }
    const m = tryMove(fen, moves.length, from, to);
    if (!m) { setRevision((r) => r + 1); return; }
    if (helpVisible) assisted.current.add(m.ply);
    setHint(0);
    setMoves((ms) => [...ms, m]);
  };

  const shapes = useMemo<DrawShape[]>(() => {
    if (!myTurn || !best) return [];
    if (assist === 'live' || hint >= 2) return [{ orig: best.slice(0, 2) as DrawShape['orig'], dest: best.slice(2, 4) as DrawShape['orig'], brush: 'green' }];
    if (hint === 1) return [{ orig: best.slice(0, 2) as DrawShape['orig'], brush: 'yellow' }];
    return [];
  }, [myTurn, best, assist, hint]);

  const finish = () => onFinish({
    moves, userColor: color, result: end.result!, reason: end.reason ?? '', assistedPlies: [...assisted.current], levelId,
  });

  const botName = `Stockfish · ${level.name}`;
  const lastMove = moves.length ? moves[moves.length - 1]!.uci : undefined;
  const score = assist === 'live' ? whiteScore(live.analysis) : null;
  const userWon = end.over && ((end.result === '1-0') === (color === 'w')) && end.result !== '1/2-1/2';

  const Bar = ({ name, side, sub }: { name: string; side: Color; sub?: string }) => (
    <div className="flex h-8 items-center gap-2 px-1 text-sm font-bold">
      <span aria-hidden className="inline-block h-3.5 w-3.5 rounded-[4px]" style={{ background: side === 'w' ? '#f1f1f0' : '#111', boxShadow: '0 0 0 1px var(--text-muted)' }} />
      <span className="truncate">{name}</span>
      {sub && <span className="chip tabular">{sub}</span>}
    </div>
  );

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1280px] flex-col gap-3 p-5">
        <header className="flex items-center gap-3">
          <button className="btn shrink-0" onClick={onExit}>← Salir</button>
          <h1 className="mr-auto min-w-0 truncate text-xl font-extrabold tracking-tight">Chequeo contra {level.name}</h1>
          <span className="chip tabular shrink-0 whitespace-nowrap">≈ {level.elo >= 3000 ? '3000+' : level.elo}</span>
        </header>
        <div className="main-grid flex items-start gap-5">
          <section className="flex flex-col" aria-label="Tablero">
            <Bar name={botName} side={color === 'w' ? 'b' : 'w'} />
            <div className="board-area" style={{ height: 'var(--board)' }}>
              {assist === 'live' && <EvalBar cp={score?.cp ?? null} mate={score?.mate ?? null} orientation={color} />}
              <Board fen={fen} orientation={color} lastMove={lastMove} shapes={shapes} onMove={handleMove} locked={!myTurn} revision={revision} />
            </div>
            <Bar name="Vos" side={color} />
          </section>

          <aside className="right-panel flex flex-col gap-3" style={{ minHeight: 'var(--board)' }}>
            <section className="card p-4" aria-live="polite">
              {!end.over ? (
                <>
                  <p className="text-base font-extrabold">{myTurn ? 'Tu turno' : thinking ? 'Stockfish está pensando…' : 'Esperando…'}</p>
                  <p className="mt-1 text-xs text-muted">
                    {assist === 'none' && 'Sin ayuda: así se mide tu nivel real.'}
                    {assist === 'hint' && 'Podés pedir una pista; esa jugada no cuenta para tu precisión.'}
                    {assist === 'live' && 'Mejor jugada en vivo activada; las jugadas con ayuda no cuentan para tu precisión.'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {assist === 'hint' && (
                      <button className="btn" disabled={!myTurn || hint >= 2} onClick={() => setHint((h) => h + 1)}>
                        {hint === 0 ? 'Pista' : hint === 1 ? 'Mostrar jugada' : 'Pista usada'}
                      </button>
                    )}
                    {!confirmResign ? (
                      <button className="btn" disabled={moves.length === 0} onClick={() => setConfirmResign(true)}>Abandonar</button>
                    ) : (
                      <>
                        <button className="btn btn-primary" onClick={() => { setResigned(true); setConfirmResign(false); }}>Sí, abandonar</button>
                        <button className="btn" onClick={() => setConfirmResign(false)}>Seguir</button>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <p className="text-lg font-extrabold" style={{ color: end.result === '1/2-1/2' ? undefined : userWon ? 'var(--accent)' : 'var(--c-blunder)' }}>
                    {end.result === '1/2-1/2' ? 'Tablas' : userWon ? '¡Ganaste!' : 'Perdiste'} · {end.reason}
                  </p>
                  <p className="mt-1 text-sm text-muted">Stockfish analiza la partida para armar tu informe.</p>
                  <div className="mt-3 flex gap-2">
                    <button className="btn btn-primary" autoFocus onClick={finish}>Ver informe</button>
                    <button className="btn" onClick={onExit}>Salir sin informe</button>
                  </div>
                </>
              )}
            </section>
            <section className="card min-h-[160px] flex-1 overflow-auto">
              <MoveList moves={moves} ply={moves.length} onSelect={() => {}} />
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
