import { useEffect, useMemo, useRef, useState } from 'react';
import type { DrawShape } from 'chessground/draw';
import {
  PHASE_LABEL, TAG_LABEL, botById, buildCheckupReport, gameToPgn, openingAlong, reviewGame, terminalAnalysis,
  type CheckupReport, type GameReview, type ParsedGame, type PositionAnalysis,
} from '@ajedrez/core';
import { Board } from './Board';
import { EvalGraph } from './EvalGraph';
import { StockfishEngine } from '../engine/stockfishEngine';
import { START_FEN } from '../lib/game';
import { CLASS_LABEL, CLASS_ORDER, classColor } from '../lib/labels';
import { useCheckups } from '../checkupStore';
import { useStore } from '../store';
import { useCoach } from '../coach/coachStore';
import type { FinishedGame } from './CheckupGame';

const DEPTH = 14;

const accColor = (a: number | null) => (a === null ? 'var(--text-muted)' : a >= 85 ? 'var(--accent)' : a >= 70 ? '#f7c631' : 'var(--c-blunder)');
const dateHeader = (t: number) => new Date(t).toISOString().slice(0, 10).replace(/-/g, '.');

interface Props { finished: FinishedGame; onAgain: () => void; onExit: () => void }

export function CheckupReportView({ finished, onAgain, onExit }: Props) {
  const level = botById(finished.levelId);
  const eco = useStore((s) => s.eco);
  const ensureEco = useStore((s) => s.ensureEco);
  const setView = useStore((s) => s.setView);
  const openInAnalysis = useStore((s) => s.openInAnalysis);
  const addEntry = useCheckups((s) => s.add);

  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{ analyses: PositionAnalysis[]; review: GameReview; report: CheckupReport } | null>(null);
  const [sel, setSel] = useState(0);
  const saved = useRef(false);

  const game = useMemo<ParsedGame>(() => ({
    headers: {
      Event: 'Chequeo', Date: dateHeader(Date.now()),
      White: finished.userColor === 'w' ? 'Vos' : `Stockfish (${level.name})`,
      Black: finished.userColor === 'b' ? 'Vos' : `Stockfish (${level.name})`,
      Result: finished.result,
    },
    startFen: START_FEN,
    moves: finished.moves,
  }), [finished, level.name]);

  useEffect(() => { ensureEco(); }, [ensureEco]);

  useEffect(() => {
    let cancelled = false;
    const engine = new StockfishEngine();
    void (async () => {
      try {
        const fens = [game.startFen, ...game.moves.map((m) => m.fenAfter)];
        const analyses: PositionAnalysis[] = [];
        for (let i = 0; i < fens.length; i++) {
          const a = terminalAnalysis(fens[i]!) ?? (await engine.analyze(fens[i]!, { depth: DEPTH, multipv: 1 }));
          if (cancelled) return;
          analyses.push(a);
          setProgress((i + 1) / fens.length);
        }
        const review = reviewGame(game, analyses);
        const report = buildCheckupReport({
          game, review, analyses, userColor: finished.userColor, result: finished.result, assistedPlies: finished.assistedPlies,
        });
        setData({ analyses, review, report });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        engine.dispose();
      }
    })();
    return () => { cancelled = true; engine.dispose(); };
  }, [game, finished]);

  const openingName = useMemo(() => {
    if (!eco) return undefined;
    const fens = [game.startFen, ...game.moves.map((m) => m.fenAfter)];
    return openingAlong(eco, fens, Math.min(fens.length - 1, 24));
  }, [eco, game]);

  // Se guarda en el historial una sola vez, cuando el informe y la apertura están listos.
  useEffect(() => {
    if (!data || saved.current) return;
    if (!eco) return;
    saved.current = true;
    const { report } = data;
    addEntry({
      id: String(Date.now()), date: Date.now(), levelId: finished.levelId, color: finished.userColor, result: finished.result,
      reason: finished.reason, accuracy: report.accuracy, acpl: report.acpl, moves: Math.ceil(game.moves.length / 2),
      assisted: report.assisted, opening: openingName?.name, pgn: gameToPgn(game), levelHint: report.levelHint,
    });
  }, [data, eco, openingName, addEntry, finished, game]);

  const crit = data?.report.critical[sel];
  const m = crit?.move;
  const boardFen = m ? game.moves[m.ply - 1]!.fenBefore : finished.moves.length ? finished.moves[finished.moves.length - 1]!.fenAfter : START_FEN;
  const shapes = useMemo<DrawShape[]>(() => {
    if (!m) return [];
    const out: DrawShape[] = [{ orig: m.uci.slice(0, 2) as DrawShape['orig'], dest: m.uci.slice(2, 4) as DrawShape['orig'], brush: 'red' }];
    if (m.bestUci && m.bestUci !== m.uci) out.push({ orig: m.bestUci.slice(0, 2) as DrawShape['orig'], dest: m.bestUci.slice(2, 4) as DrawShape['orig'], brush: 'green' });
    return out;
  }, [m]);

  const goTo = (mod: 'openings' | 'tactics' | 'endgames' | 'analyze') => {
    if (mod === 'analyze' && data) openInAnalysis(game, finished.userColor, { analyses: data.analyses, result: data.review });
    else setView(mod === 'analyze' ? 'analyze' : mod);
  };

  // Abre Análisis parado en la jugada elegida y le pide al coach que explique el error.
  const explainWithCoach = () => {
    if (!data || !m) return;
    openInAnalysis(game, finished.userColor, { analyses: data.analyses, result: data.review });
    useStore.getState().setPly(m.ply);
    useStore.getState().setAnalyzeTab('coach');
    useCoach.getState().clear();
    useCoach.getState().setPending('why');
  };

  const outcomeText = finished.result === '1/2-1/2' ? 'Tablas' : data?.report.outcome === 'win' ? 'Victoria' : data?.report.outcome === 'loss' ? 'Derrota' : '';
  const r = data?.report;

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1280px] flex-col gap-3 p-5">
        <header className="flex items-center gap-3">
          <button className="btn shrink-0" onClick={onExit}>← Salir</button>
          <div className="mr-auto min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight">Informe del chequeo</h1>
            <p className="truncate text-xs text-muted">
              {outcomeText && <b style={{ color: r?.outcome === 'win' ? 'var(--accent)' : r?.outcome === 'loss' ? 'var(--c-blunder)' : undefined }}>{outcomeText}</b>}
              {outcomeText && ' · '}{finished.reason} · vs {level.name} (≈{level.elo >= 3000 ? '3000+' : level.elo}) · {Math.ceil(game.moves.length / 2)} jugadas
              {openingName && <> · {openingName.eco} {openingName.name}</>}
            </p>
          </div>
        </header>

        {error && <p className="card p-4 text-sm" style={{ color: 'var(--c-blunder)' }}>No se pudo analizar la partida: {error}</p>}
        {!data && !error && (
          <section className="card p-6">
            <p className="text-sm font-semibold">Stockfish está analizando tu partida…</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${progress * 100}%` }} />
            </div>
            <p className="tabular mt-2 text-xs text-muted">{Math.round(progress * 100)}%</p>
          </section>
        )}

        {data && r && (
          <div className="main-grid flex items-start gap-5">
            <section className="flex flex-col gap-2" aria-label="Momento crítico">
              <div className="board-area" style={{ height: 'var(--board)' }}>
                <Board fen={boardFen} orientation={finished.userColor} lastMove={m ? game.moves[m.ply - 2]?.uci : undefined} shapes={shapes} locked />
              </div>
              <p className="max-w-[var(--board)] text-xs text-muted" style={{ minHeight: 32 }}>
                {m
                  ? <>Posición antes de <b className="text-ink">{Math.ceil(m.ply / 2)}{m.color === 'w' ? '.' : '…'} {m.san}</b> · <span style={{ color: '#e5534b' }}>rojo: tu jugada</span>{m.bestSan && <> · <span style={{ color: 'var(--accent)' }}>verde: {m.bestSan}</span></>}</>
                  : 'Sin errores graves para mostrar. ¡Bien jugado!'}
              </p>
              {m && <div><button className="btn" onClick={explainWithCoach}>Explicar con el Coach</button></div>}
            </section>

            <aside className="right-panel flex flex-col gap-3">
              <section className="card grid grid-cols-3 gap-3 p-4">
                <Stat label="Precisión" value={r.accuracy === null ? '—' : `${r.accuracy.toFixed(1)}%`} color={accColor(r.accuracy)} />
                <Stat label="ACPL" value={r.acpl === null ? '—' : r.acpl.toFixed(0)} />
                <Stat label="Con ayuda" value={String(r.assisted)} />
              </section>
              {r.assisted > 0 && <p className="px-1 text-xs text-muted">Las {r.assisted} jugada{r.assisted > 1 ? 's' : ''} con ayuda no cuentan para la precisión.</p>}

              <section className="card p-4">
                <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Por fase</h2>
                <div className="flex flex-col gap-2.5">
                  {r.byPhase.map((p) => (
                    <div key={p.phase}>
                      <div className="flex items-baseline justify-between text-sm">
                        <span className="font-semibold">{PHASE_LABEL[p.phase]}</span>
                        <span className="tabular text-xs text-muted">
                          {p.moves === 0 ? 'no se jugó' : <>{p.moves} jug. · {p.errors} error{p.errors === 1 ? '' : 'es'} · <b style={{ color: accColor(p.accuracy) }}>{p.accuracy!.toFixed(0)}%</b></>}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
                        <div className="h-full rounded-full" style={{ width: `${p.accuracy ?? 0}%`, background: accColor(p.accuracy) }} />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="card p-4">
                <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Tus jugadas</h2>
                <div className="flex flex-wrap gap-1.5">
                  {CLASS_ORDER.map((c) => (
                    <span key={c} className="chip tabular"><span className="dot" style={{ background: classColor(c) }} />{CLASS_LABEL[c]} {r.counts[c]}</span>
                  ))}
                </div>
                <div className="mt-3"><EvalGraph analyses={data.analyses} ply={m?.ply ?? 0} onSelect={(p) => { const i = r.critical.findIndex((c) => c.move.ply === p); if (i >= 0) setSel(i); }} /></div>
              </section>

              {r.critical.length > 0 && (
                <section className="card p-4">
                  <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Momentos críticos</h2>
                  <ul className="flex flex-col gap-1">
                    {r.critical.map((c, i) => (
                      <li key={c.move.ply}>
                        <button
                          onClick={() => setSel(i)} aria-pressed={i === sel}
                          className="w-full rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-3"
                          style={i === sel ? { background: 'var(--surface-3)', boxShadow: 'inset 2px 0 0 var(--accent)' } : undefined}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 font-semibold">
                              <span className="dot" style={{ background: classColor(c.move.cls) }} />
                              {Math.ceil(c.move.ply / 2)}{c.move.color === 'w' ? '.' : '…'} {c.move.san}
                            </span>
                            <span className="tabular text-xs text-muted">−{c.move.winLoss.toFixed(0)}%{c.move.bestSan ? ` · mejor ${c.move.bestSan}` : ''}</span>
                          </span>
                          <span className="mt-0.5 flex flex-wrap gap-1 text-[11px] text-muted">
                            <span>{PHASE_LABEL[c.phase]}</span>
                            {c.tags.map((t) => <span key={t} className="chip" style={{ height: 18 }}>{TAG_LABEL[t]}</span>)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="card p-4">
                <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Qué entrenar</h2>
                <ul className="flex flex-col gap-2">
                  {r.advice.map((a) => (
                    <li key={a.text} className="flex items-start justify-between gap-3 text-sm">
                      <span className="leading-snug text-muted">{a.text}</span>
                      <button className="btn h-8 shrink-0" onClick={() => goTo(a.module)}>
                        {{ openings: 'Aperturas', tactics: 'Tácticas', endgames: 'Finales', analyze: 'Analizar' }[a.module]}
                      </button>
                    </li>
                  ))}
                </ul>
                {r.levelHint !== 'same' && (
                  <p className="mt-3 text-sm font-semibold" style={{ color: 'var(--accent)' }}>
                    {r.levelHint === 'up' ? 'Jugaste muy bien: probá un nivel más alto.' : 'Fue difícil: probá un nivel más bajo para ganar confianza.'}
                  </p>
                )}
              </section>

              <div className="flex flex-wrap gap-2">
                <button className="btn btn-primary" onClick={onAgain}>Jugar otra</button>
                <button className="btn" onClick={() => goTo('analyze')}>Abrir en Análisis</button>
              </div>
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="text-center">
      <p className="tabular text-2xl font-extrabold leading-none" style={color ? { color } : undefined}>{value}</p>
      <p className="mt-1 text-[11px] text-muted">{label}</p>
    </div>
  );
}
