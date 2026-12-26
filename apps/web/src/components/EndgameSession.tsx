import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { DrawShape } from 'chessground/draw';
import { judgeEndgameMove, scoreToCp, type EndgameDef, type PositionAnalysis } from '@ajedrez/core';
import { Board } from './Board';
import { StockfishEngine } from '../engine/stockfishEngine';
import { tryMove } from '../lib/game';
import { useEndgames } from '../endgameStore';

const THINK_DEPTH = 14;
const SURVIVE_MOVES = 20; // para objetivos de tablas

/** Evaluación en centipeones desde la perspectiva del usuario, a partir de un análisis del lado que mueve. */
function userCp(a: PositionAnalysis, user: 'w' | 'b'): number {
  const top = a.lines[0];
  if (!top) return 0;
  const stm = a.fen.split(' ')[1] as 'w' | 'b';
  return scoreToCp(top.score) * (stm === user ? 1 : -1);
}

type Status = 'loading' | 'playing' | 'thinking' | 'slipped' | 'won' | 'lost' | 'drawn';
interface Snap { fen: string; lastMove?: string; userMoves: number }

export function EndgameSession({ def, onExit, onRetry }: { def: EndgameDef; onExit: () => void; onRetry: () => void }) {
  const record = useEndgames((s) => s.record);
  const engine = useRef<StockfishEngine | null>(null);
  const alive = useRef(true);
  const reported = useRef(false);

  const [fen, setFen] = useState(def.fen);
  const [lastMove, setLastMove] = useState<string | undefined>();
  const [status, setStatus] = useState<Status>('loading');
  const [revision, setRevision] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [userMoves, setUserMoves] = useState(0);
  const [hintOn, setHintOn] = useState(false);
  const [hints, setHints] = useState(0);
  // Estado del turno del usuario: evaluación y mejor jugada ANTES de mover.
  const cur = useRef<{ cp: number; best?: string } | null>(null);
  const history = useRef<Snap[]>([]);
  const pending = useRef<{ before: Snap; afterFen: string; reply?: { uci: string; fen: string }; best?: string; bestSan?: string } | null>(null);

  const eng = () => (engine.current ??= new StockfishEngine());
  const analyze = useCallback((f: string, depth = THINK_DEPTH) => eng().analyze(f, { depth, multipv: 1 }), []);

  const bestSan = (f: string, uci?: string) => {
    if (!uci) return undefined;
    try { return new Chess(f).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return undefined; }
  };

  const report = useCallback((success: boolean) => {
    if (reported.current) return;
    reported.current = true;
    record(def.id, success);
  }, [record, def.id]);

  /** Empieza (o continúa) el turno del usuario: evalúa su posición para poder juzgar su próxima jugada. */
  const beginUserTurn = useCallback(async (f: string) => {
    const a = await analyze(f);
    if (!alive.current) return;
    cur.current = { cp: userCp(a, def.side), best: a.lines[0]?.pv[0] };
    setStatus('playing');
  }, [analyze, def.side]);

  // Arranque: si el motor mueve primero, juega; luego empieza el turno del usuario.
  useEffect(() => {
    alive.current = true;
    (async () => {
      let f = def.fen;
      let last: string | undefined;
      if (f.split(' ')[1] !== def.side) {
        const a = await analyze(f, 12);
        if (!alive.current) return;
        const u = a.lines[0]?.pv[0];
        if (u) {
          const c = new Chess(f);
          c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
          f = c.fen(); last = u;
        }
        await new Promise((r) => setTimeout(r, 500));
        setFen(f); setLastMove(last);
      }
      history.current = [{ fen: f, lastMove: last, userMoves: 0 }];
      await beginUserTurn(f);
    })();
    return () => { alive.current = false; engine.current?.dispose(); engine.current = null; };
  }, [def, analyze, beginUserTurn]);

  const gameOverStatus = (c: Chess): Status | null => {
    if (c.isCheckmate()) return c.turn() === def.side ? 'lost' : 'won';
    if (c.isDraw()) return 'drawn';
    return null;
  };

  const end = (s: Status, extra?: string) => {
    setStatus(s);
    const success = s === 'won' || (s === 'drawn' && def.goal === 'draw');
    setNote(extra ?? null);
    report(success);
  };

  const applyEngineReply = async (count: number, reply?: { uci: string; fen: string }) => {
    if (!reply) { setStatus('playing'); return; }
    await new Promise((r) => setTimeout(r, 350));
    if (!alive.current) return;
    setFen(reply.fen); setLastMove(reply.uci);
    const c = new Chess(reply.fen);
    const over = gameOverStatus(c);
    if (over) {
      end(over, over === 'lost' ? 'Te dieron mate.' : over === 'drawn' ? (def.goal === 'draw' ? '¡Tablas! Lo lograste.' : 'Terminó en tablas: no lograste ganar.') : undefined);
      return;
    }
    history.current.push({ fen: reply.fen, lastMove: reply.uci, userMoves: count });
    await beginUserTurn(reply.fen);
  };

  const handleMove = async (from: string, to: string) => {
    if (status !== 'playing' || !cur.current) return;
    const before: Snap = { fen, lastMove, userMoves };
    const m = tryMove(fen, 0, from, to);
    if (!m) { setRevision((r) => r + 1); return; }
    const count = userMoves + 1;
    setUserMoves(count); setHintOn(false);
    setFen(m.fenAfter); setLastMove(m.uci);
    setNote(null);

    const c = new Chess(m.fenAfter);
    const over = gameOverStatus(c);
    if (over) {
      end(over, over === 'won' ? '¡Mate! Lo lograste.' : over === 'drawn' ? (def.goal === 'draw' ? '¡Tablas! Lo lograste.' : 'Tablas: se escapó la victoria.') : undefined);
      return;
    }

    setStatus('thinking');
    const a = await analyze(m.fenAfter);
    if (!alive.current) return;
    const now = userCp(a, def.side);
    const reply = a.lines[0]?.pv[0];
    let replyData: { uci: string; fen: string } | undefined;
    if (reply) {
      const rc = new Chess(m.fenAfter);
      rc.move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] });
      replyData = { uci: reply, fen: rc.fen() };
    }
    const verdict = judgeEndgameMove(def.goal, cur.current.cp, now);
    if (verdict === 'slipped') {
      pending.current = { before, afterFen: m.fenAfter, reply: replyData, best: cur.current.best, bestSan: bestSan(before.fen, cur.current.best) };
      setStatus('slipped');
      return;
    }
    if (def.goal === 'draw' && count >= SURVIVE_MOVES) {
      setStatus('drawn'); setNote(`¡Resististe ${SURVIVE_MOVES} jugadas sin perder! Las tablas están aseguradas.`); report(true);
      return;
    }
    await applyEngineReply(count, replyData);
  };

  const undoSlip = () => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setFen(p.before.fen); setLastMove(p.before.lastMove); setUserMoves(p.before.userMoves);
    setRevision((r) => r + 1);
    setNote(null);
    setStatus('playing');
  };

  const continueAnyway = async () => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setStatus('thinking');
    setNote(null);
    // Perdió la referencia anterior: se vuelve a evaluar al llegar al nuevo turno.
    await applyEngineReply(userMoves, p.reply);
  };

  const undoMove = () => {
    // Deshacer = volver al último turno del usuario anterior.
    if (status !== 'playing' || history.current.length < 2) return;
    history.current.pop();
    const prev = history.current[history.current.length - 1]!;
    setFen(prev.fen); setLastMove(prev.lastMove); setUserMoves(prev.userMoves);
    setRevision((r) => r + 1);
    setStatus('loading');
    void beginUserTurn(prev.fen);
  };

  const hintShapes: DrawShape[] = useMemo(() => {
    const b = cur.current?.best;
    return hintOn && status === 'playing' && b
      ? [{ orig: b.slice(0, 2) as DrawShape['orig'], dest: b.slice(2, 4) as DrawShape['orig'], brush: 'green' }]
      : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hintOn, status, fen]);

  const finished = status === 'won' || status === 'lost' || status === 'drawn';
  const success = status === 'won' || (status === 'drawn' && def.goal === 'draw');

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1280px] flex-col gap-3 p-5">
        <header className="flex items-center gap-3">
          <button className="btn shrink-0" onClick={onExit}>← Salir</button>
          <h1 className="mr-auto min-w-0 truncate text-xl font-extrabold tracking-tight">{def.name}</h1>
          <span className="chip tabular shrink-0 whitespace-nowrap">{userMoves} jugadas</span>
        </header>
        <div className="main-grid flex items-start gap-5">
          <section aria-label="Tablero">
            <div className="board-area" style={{ height: 'var(--board)' }}>
              <Board fen={fen} orientation={def.side} lastMove={lastMove} shapes={hintShapes} onMove={handleMove} locked={status !== 'playing'} revision={revision} />
            </div>
          </section>

          <aside className="right-panel flex flex-col gap-3">
            <section className="card p-4">
              <div className="flex items-center gap-2">
                <span className="chip" style={def.goal === 'win' ? { background: 'var(--accent)', color: 'var(--accent-contrast)' } : undefined}>
                  Objetivo: {def.goal === 'win' ? 'ganar' : 'tablas'}
                </span>
                <span className="text-xs text-muted">Jugás con {def.side === 'w' ? 'blancas' : 'negras'}</span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted"><b className="text-ink">Idea clave:</b> {def.idea}</p>
            </section>

            <section className="card p-4" aria-live="polite">
              {status === 'loading' && <p className="text-sm text-muted">Preparando la posición…</p>}
              {status === 'thinking' && <p className="text-sm text-muted">El motor está pensando…</p>}
              {status === 'playing' && (
                <>
                  <p className="font-bold">Tu turno</p>
                  <p className="mt-1 text-xs text-muted">{def.goal === 'win' ? 'Mantené la posición ganada hasta dar mate.' : `Aguantá ${SURVIVE_MOVES} jugadas sin perder, o forzá tablas.`}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button className="btn" onClick={() => { setHintOn(true); setHints((h) => h + 1); }} disabled={hintOn}>Pista</button>
                    <button className="btn" onClick={undoMove} disabled={history.current.length < 2}>Deshacer</button>
                  </div>
                </>
              )}
              {status === 'slipped' && pending.current && (
                <>
                  <p className="font-extrabold" style={{ color: 'var(--c-mistake)' }}>
                    {def.goal === 'win' ? 'Soltaste la victoria' : 'Esa jugada pierde'}
                  </p>
                  {pending.current.bestSan && <p className="mt-1 text-sm text-muted">Era mejor <b className="text-ink">{pending.current.bestSan}</b>.</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button className="btn btn-primary" onClick={undoSlip}>Deshacer</button>
                    <button className="btn" onClick={continueAnyway}>Seguir igual</button>
                  </div>
                </>
              )}
              {finished && (
                <>
                  <p className="text-lg font-extrabold" style={{ color: success ? 'var(--accent)' : 'var(--c-blunder)' }}>
                    {success ? '¡Objetivo logrado!' : 'No se logró'}
                  </p>
                  {note && <p className="mt-1 text-sm text-muted">{note}</p>}
                  {hints > 0 && <p className="mt-1 text-xs text-muted">Usaste {hints} pista{hints > 1 ? 's' : ''}.</p>}
                  <div className="mt-3 flex gap-2">
                    <button className="btn btn-primary" onClick={onRetry}>Reintentar</button>
                    <button className="btn" onClick={onExit}>Volver a la lista</button>
                  </div>
                </>
              )}
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
