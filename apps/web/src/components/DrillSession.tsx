import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import type { DrawShape } from 'chessground/draw';
import {
  buildSession, drillCards, dueLabel, formatPath, openingAlong,
  type DrillCard, type Grade, type RepEdge, type Repertoire,
} from '@ajedrez/core';
import { Board } from './Board';
import { KindBadge } from './KindBadge';
import { tryMove } from '../lib/game';
import { useOpenings } from '../openingsStore';
import { useStore } from '../store';

interface QItem { card: DrillCard; isNew: boolean; practice: boolean }
type Tally = { good: number; hard: number; again: number };

export function DrillSession({ rep, onExit }: { rep: Repertoire; onExit: () => void }) {
  const [queue, setQueue] = useState<QItem[]>(() => {
    const { cards: states, newPerSession } = useOpenings.getState();
    const plan = buildSession(drillCards(rep), states, Date.now(), { newLimit: newPerSession });
    return [
      ...plan.due.map((card) => ({ card, isNew: false, practice: false })),
      ...plan.fresh.map((card) => ({ card, isNew: true, practice: false })),
    ];
  });
  const [idx, setIdx] = useState(0);
  const [tally, setTally] = useState<Tally>({ good: 0, hard: 0, again: 0 });

  if (queue.length === 0) {
    return (
      <Shell title="Entrenar" onExit={onExit}>
        <div className="card mx-auto mt-10 max-w-md p-8 text-center">
          <p className="text-3xl">🎉</p>
          <h2 className="mt-2 text-lg font-extrabold">Todo al día</h2>
          <p className="mt-1 text-sm text-muted">No hay tarjetas pendientes ni nuevas para hoy. Volvé más tarde o aumentá las tarjetas nuevas por sesión.</p>
          <button className="btn btn-primary mt-4" onClick={onExit}>Volver</button>
        </div>
      </Shell>
    );
  }

  if (idx >= queue.length) {
    const graded = tally.good + tally.hard + tally.again;
    const pct = graded ? Math.round(((tally.good + tally.hard) / graded) * 100) : 100;
    return (
      <Shell title="Sesión completa" onExit={onExit}>
        <div className="card mx-auto mt-10 max-w-md p-8 text-center">
          <p className="tabular text-5xl font-extrabold" style={{ color: 'var(--accent)' }}>{pct}%</p>
          <p className="mt-1 text-sm text-muted">aciertos sin fallar</p>
          <div className="mt-4 grid grid-cols-3 gap-2 text-sm">
            <Stat label="Bien" value={tally.good} color="var(--c-best)" />
            <Stat label="Con pista" value={tally.hard} color="var(--c-inaccuracy)" />
            <Stat label="Falladas" value={tally.again} color="var(--c-blunder)" />
          </div>
          <button className="btn btn-primary mt-6" onClick={onExit}>Terminar</button>
        </div>
      </Shell>
    );
  }

  const item = queue[idx]!;
  return (
    <DrillCardView
      key={`${idx}:${item.card.id}`}
      rep={rep} item={item} index={idx} total={queue.length}
      onGrade={(g) => setTally((t) => ({ ...t, [g]: t[g as keyof Tally] + 1 }))}
      onNext={(failed) => {
        // Una tarjeta fallada vuelve al final de la sesión como práctica (sin volver a puntuar).
        if (failed && !item.practice) setQueue((q) => [...q, { ...item, isNew: false, practice: true }]);
        setIdx((i) => i + 1);
      }}
      onExit={onExit}
    />
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded-lg bg-surface-2 p-3">
      <p className="tabular text-2xl font-extrabold" style={{ color }}>{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

function Shell({ title, onExit, children }: { title: string; onExit: () => void; children: React.ReactNode }) {
  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1280px] flex-col gap-3 p-5">
        <header className="flex items-center gap-3">
          <button className="btn" onClick={onExit}>← Salir</button>
          <h1 className="text-xl font-extrabold tracking-tight">{title}</h1>
        </header>
        {children}
      </div>
    </main>
  );
}

interface CardViewProps {
  rep: Repertoire; item: QItem; index: number; total: number;
  onGrade: (g: Grade) => void; onNext: (failed: boolean) => void; onExit: () => void;
}

function DrillCardView({ rep, item, index, total, onGrade, onNext, onExit }: CardViewProps) {
  const { card, isNew, practice } = item;
  const rate = useOpenings((s) => s.rate);
  const eco = useStore((s) => s.eco);
  const ensureEco = useStore((s) => s.ensureEco);
  useEffect(() => { ensureEco(); }, [ensureEco]);

  const [phase, setPhase] = useState<'ask' | 'done'>('ask');
  const [fen, setFen] = useState(card.fen);
  const [lastMove, setLastMove] = useState<string | undefined>();
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  const [wrong, setWrong] = useState(0);
  const [hint, setHint] = useState(false);
  const [reveal, setReveal] = useState(isNew);
  const [msg, setMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{ edge: RepEdge; due?: string } | null>(null);

  const main = card.answers[0]!;
  const mainSan = main.san;

  const opening = useMemo(() => {
    if (!eco) return undefined;
    const c = new Chess();
    const fens = [c.fen()];
    for (const san of card.path) { c.move(san); fens.push(c.fen()); }
    return openingAlong(eco, fens, fens.length - 1);
  }, [eco, card.path]);

  // Las tarjetas nuevas no se penalizan: los intentos fallidos son parte de aprenderlas.
  const penalize = () => {
    if (failed || isNew) return;
    setFailed(true);
    if (!practice) { rate(card.id, 'again'); onGrade('again'); }
  };

  const handleMove = (from: string, to: string) => {
    if (phase !== 'ask') return;
    const m = tryMove(card.fen, card.depth, from, to);
    const edge = m ? card.answers.find((a) => a.uci === m.uci) : undefined;
    if (!m || !edge) {
      penalize();
      const n = wrong + 1;
      setWrong(n);
      setRevision((r) => r + 1);
      if (n >= 2) setReveal(true);
      setMsg(n >= 2 ? 'Todavía no. Te marqué la jugada en el tablero.' : 'Esa no es. Probá de nuevo.');
      return;
    }
    let due: string | undefined;
    if (!practice && !failed) {
      const grade: Grade = hint && !isNew ? 'hard' : 'good';
      const s = rate(card.id, grade);
      onGrade(grade);
      due = dueLabel(s, Date.now());
    } else if (failed && !practice) {
      due = dueLabel(useOpenings.getState().cards[card.id]!, Date.now());
    }
    setFen(m.fenAfter);
    setLastMove(m.uci);
    setMsg(null);
    setResult({ edge, due });
    setPhase('done');
  };

  const next = () => onNext(failed);
  useEffect(() => {
    if (phase !== 'done') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter') next(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const shapes: DrawShape[] = [];
  if (phase === 'ask' && reveal) shapes.push({ orig: main.uci.slice(0, 2) as DrawShape['orig'], dest: main.uci.slice(2, 4) as DrawShape['orig'], brush: 'green' });
  else if (phase === 'ask' && hint) shapes.push({ orig: main.uci.slice(0, 2) as DrawShape['orig'], brush: 'yellow' });

  const replies = result ? (rep.nodes[result.edge.to]?.edges ?? []) : [];
  const label = practice ? 'Práctica' : isNew ? 'Nueva' : 'Repaso';

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1280px] flex-col gap-3 p-5">
        <header className="flex items-center gap-3">
          <button className="btn" onClick={onExit}>← Salir</button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-extrabold tracking-tight">{rep.name}</h1>
            <div className="mt-1 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${(index / total) * 100}%` }} />
            </div>
          </div>
          <span className="tabular text-sm text-muted">{index + 1} / {total}</span>
        </header>

        <div className="main-grid flex items-start gap-5">
          <section aria-label="Tablero">
            <div className="board-area" style={{ height: 'var(--board)' }}>
              <Board fen={fen} orientation={rep.side} lastMove={lastMove} shapes={shapes} onMove={handleMove} locked={phase === 'done'} revision={revision} />
            </div>
          </section>

          <aside className="right-panel flex flex-col gap-3">
            <section className="card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="chip" style={{ background: 'var(--accent)', color: 'var(--accent-contrast)' }}>{label}</span>
                {card.flags.includes('trap') && <KindBadge kind="trap" />}
                {card.flags.includes('deviation') && <KindBadge kind="deviation" />}
                {opening && <span className="chip tabular">{opening.eco}</span>}
              </div>
              {opening && <p className="mt-2 font-bold">{opening.name}</p>}
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {card.path.length ? formatPath(card.path) : 'Posición inicial'}
              </p>
            </section>

            <section className="card p-4" aria-live="polite">
              {phase === 'ask' ? (
                <>
                  <p className="font-bold">
                    {isNew ? 'Jugada nueva: jugala en el tablero para aprenderla.' : `Te toca mover con ${rep.side === 'w' ? 'blancas' : 'negras'}. ¿Cuál es tu jugada?`}
                  </p>
                  {isNew && (
                    <p className="mt-2 text-sm leading-relaxed">
                      <b style={{ color: 'var(--accent)' }}>{mainSan}</b>
                      {main.note ? <span className="text-muted"> — {main.note}</span> : null}
                    </p>
                  )}
                  {msg && <p className="mt-2 text-sm font-semibold" style={{ color: 'var(--c-blunder)' }}>{msg}</p>}
                  {!isNew && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button className="btn" disabled={hint || reveal} onClick={() => setHint(true)}>Pista</button>
                      <button className="btn" disabled={reveal} onClick={() => { penalize(); setReveal(true); }}>Mostrar respuesta</button>
                    </div>
                  )}
                </>
              ) : result && (
                <>
                  <p className="flex items-center gap-2 text-base font-extrabold" style={{ color: failed ? 'var(--c-inaccuracy)' : 'var(--accent)' }}>
                    {failed ? 'Ahora sí' : '¡Correcto!'} <span className="text-ink">{result.edge.san}</span>
                    {result.edge.kind !== 'main' && <KindBadge kind={result.edge.kind} />}
                  </p>
                  {result.edge.note && <p className="mt-2 text-sm leading-relaxed text-muted">{result.edge.note}</p>}
                  {replies.length > 0 && (
                    <div className="mt-3">
                      <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">Respuestas del rival</h3>
                      <ul className="flex flex-col gap-1.5">
                        {replies.map((r) => (
                          <li key={r.uci} className="text-sm">
                            <span className="inline-flex items-center gap-2 font-semibold">
                              {r.san}{r.kind !== 'main' && <KindBadge kind={r.kind} />}
                            </span>
                            {r.note && <span className="text-muted"> — {r.note}</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="mt-4 flex items-center gap-3">
                    <button className="btn btn-primary" onClick={next} autoFocus>Siguiente <span className="kbd">Enter</span></button>
                    {result.due && <span className="text-xs text-muted">Próximo repaso {result.due}</span>}
                    {failed && !practice && <span className="text-xs text-muted">Volverá a salir en esta sesión</span>}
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
