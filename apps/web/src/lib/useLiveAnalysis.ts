import { useEffect, useState } from 'react';
import { terminalAnalysis, scoreToCp, type PositionAnalysis } from '@ajedrez/core';
import { StockfishEngine } from '../engine/stockfishEngine';

let engine: StockfishEngine | null = null;
const getEngine = () => (engine ??= new StockfishEngine());

/** Análisis en vivo de la posición actual (se cancela y reinicia al cambiar la posición). */
export function useLiveAnalysis(fen: string, depth: number, multipv: number, enabled: boolean) {
  const [state, setState] = useState<{ fen: string; analysis: PositionAnalysis | null; done: boolean }>({
    fen, analysis: null, done: false,
  });

  useEffect(() => {
    const term = terminalAnalysis(fen);
    if (term) { setState({ fen, analysis: term, done: true }); return; }
    if (!enabled) { setState({ fen, analysis: null, done: false }); return; }
    const ac = new AbortController();
    setState((s) => ({ fen, analysis: s.fen === fen ? s.analysis : null, done: false }));
    getEngine()
      .analyze(fen, {
        depth, multipv, signal: ac.signal,
        onInfo: (a) => { if (!ac.signal.aborted) setState({ fen, analysis: a, done: false }); },
      })
      .then((a) => { if (!ac.signal.aborted) setState({ fen, analysis: a, done: true }); })
      .catch(() => {});
    return () => ac.abort();
  }, [fen, depth, multipv, enabled]);

  return state.fen === fen ? state : { fen, analysis: null, done: false };
}

/** Evaluación desde la perspectiva de blancas: centipeones y mate (si lo hay). */
export function whiteScore(a: PositionAnalysis | null): { cp: number; mate: number | null } | null {
  const top = a?.lines[0];
  if (!a || !top) return null;
  const sign = a.fen.split(' ')[1] === 'b' ? -1 : 1;
  const mate = top.score.mate ? top.score.mate * sign : null;
  return { cp: scoreToCp(top.score) * sign, mate };
}
