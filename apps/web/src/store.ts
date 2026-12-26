import { create } from 'zustand';
import { Chess } from 'chess.js';
import {
  parsePgn, reviewGame, terminalAnalysis, loadEco,
  type EcoIndex, type GameReview, type ParsedGame, type PositionAnalysis,
} from '@ajedrez/core';
import { StockfishEngine } from './engine/stockfishEngine';
import { emptyGame, fenAt, tryMove, SAMPLE_PGN } from './lib/game';

type Theme = 'dark' | 'light';
type Color = 'w' | 'b';

interface ReviewState {
  status: 'idle' | 'running' | 'done' | 'error';
  progress: number;
  analyses: PositionAnalysis[];
  result: GameReview | null;
  error?: string;
}
const idleReview = (): ReviewState => ({ status: 'idle', progress: 0, analyses: [], result: null });

interface Prefs {
  theme: Theme;
  showArrows: boolean;
  multipv: number;
  liveDepth: number;
  reviewDepth: number;
}

export type View = 'analyze' | 'openings' | 'tactics' | 'endgames' | 'checkup' | 'scanner';
export type AnalyzeTab = 'moves' | 'review' | 'coach';

interface State extends Prefs {
  view: View;
  setView: (v: View) => void;
  /** Pestaña del panel derecho de Análisis (el Coach vive ahí). */
  analyzeTab: AnalyzeTab;
  setAnalyzeTab: (t: AnalyzeTab) => void;
  eco: EcoIndex | null;
  ensureEco: () => void;
  game: ParsedGame;
  ply: number;
  orientation: Color;
  review: ReviewState;
  setPly: (p: number) => void;
  step: (d: number) => void;
  flip: () => void;
  loadPgn: (pgn: string) => string | null;
  loadSample: () => void;
  playMove: (from: string, to: string) => void;
  /** Abre una posición suelta (p. ej. la del escáner) en Análisis. */
  loadFen: (fen: string, orientation: Color) => void;
  newGame: () => void;
  /** Abre una partida en Análisis, con su revisión ya hecha si se tiene. */
  openInAnalysis: (game: ParsedGame, orientation: Color, done?: { analyses: PositionAnalysis[]; result: GameReview }) => void;
  setPref: <K extends keyof Prefs>(k: K, v: Prefs[K]) => void;
  runReview: () => Promise<void>;
}

const PREFS_KEY = 'ajedrez.prefs';
const defaults: Prefs = { theme: 'dark', showArrows: true, multipv: 3, liveDepth: 18, reviewDepth: 14 };

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch { /* sin preferencias guardadas */ }
  return defaults;
}

let reviewEngine: StockfishEngine | null = null;
let reviewToken = 0;

export const useStore = create<State>((set, get) => ({
  ...loadPrefs(),
  view: 'analyze',
  setView: (view) => set({ view }),
  analyzeTab: 'moves',
  setAnalyzeTab: (analyzeTab) => set({ analyzeTab }),
  eco: null,
  ensureEco: () => { if (!get().eco) void loadEco().then((eco) => set({ eco })); },
  game: emptyGame(),
  ply: 0,
  orientation: 'w',
  review: idleReview(),

  setPly: (p) => set((s) => ({ ply: Math.max(0, Math.min(s.game.moves.length, p)) })),
  step: (d) => get().setPly(get().ply + d),
  flip: () => set((s) => ({ orientation: s.orientation === 'w' ? 'b' : 'w' })),

  loadPgn: (pgn) => {
    try {
      const game = parsePgn(pgn);
      reviewToken++;
      set({ game, ply: 0, review: idleReview() });
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'PGN inválido';
    }
  },
  loadSample: () => { get().loadPgn(SAMPLE_PGN); },
  newGame: () => { reviewToken++; set({ game: emptyGame(), ply: 0, review: idleReview() }); },

  openInAnalysis: (game, orientation, done) => {
    reviewToken++;
    set({
      game, ply: 0, orientation, view: 'analyze',
      review: done ? { status: 'done', progress: 1, analyses: done.analyses, result: done.result } : idleReview(),
    });
  },

  loadFen: (fen, orientation) => {
    reviewToken++;
    set({ game: { headers: { FEN: fen, SetUp: '1' }, startFen: fen, moves: [] }, ply: 0, orientation, view: 'analyze', review: idleReview() });
  },

  playMove: (from, to) => {
    const { game, ply } = get();
    const fen = fenAt(game, ply);
    const m = tryMove(fen, ply, from, to);
    if (!m) return;
    const next = game.moves[ply];
    if (next && next.uci === m.uci) { set({ ply: ply + 1 }); return; }
    // Jugada nueva: se descarta el resto de la partida y la revisión deja de ser válida.
    reviewToken++;
    set({ game: { ...game, moves: [...game.moves.slice(0, ply), m] }, ply: ply + 1, review: idleReview() });
  },

  setPref: (k, v) => {
    set({ [k]: v } as Partial<State>);
    const s = get();
    const prefs: Prefs = { theme: s.theme, showArrows: s.showArrows, multipv: s.multipv, liveDepth: s.liveDepth, reviewDepth: s.reviewDepth };
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); localStorage.setItem('ajedrez.theme', s.theme); } catch { /* sin storage */ }
    if (k === 'theme') document.documentElement.dataset.theme = v as Theme;
  },

  runReview: async () => {
    const { game, reviewDepth } = get();
    if (game.moves.length === 0) return;
    const token = ++reviewToken;
    reviewEngine ??= new StockfishEngine();
    const fens = [game.startFen, ...game.moves.map((m) => m.fenAfter)];
    const analyses: PositionAnalysis[] = [];
    set({ review: { status: 'running', progress: 0, analyses: [], result: null } });
    try {
      for (let i = 0; i < fens.length; i++) {
        const fen = fens[i]!;
        const a = terminalAnalysis(fen) ?? (await reviewEngine.analyze(fen, { depth: reviewDepth, multipv: 1 }));
        if (token !== reviewToken) return; // se cargó otra partida o se cambió una jugada
        analyses.push(a);
        set({ review: { status: 'running', progress: (i + 1) / fens.length, analyses: [...analyses], result: null } });
      }
      const result = reviewGame(game, analyses);
      set({ review: { status: 'done', progress: 1, analyses, result } });
    } catch (e) {
      if (token === reviewToken) set({ review: { ...idleReview(), status: 'error', error: e instanceof Error ? e.message : String(e) } });
    }
  },
}));

export const currentFen = (s: Pick<State, 'game' | 'ply'>) => fenAt(s.game, s.ply);
export const isGameOver = (fen: string) => new Chess(fen).isGameOver();
