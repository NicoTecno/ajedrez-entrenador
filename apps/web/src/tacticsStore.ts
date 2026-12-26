import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  START_RATING, THEME_BY_KEY, reviewCard, updateRating,
  type CardState, type Puzzle,
} from '@ajedrez/core';

export type Outcome = 'solved' | 'failed' | 'assisted';
interface ThemeStat { attempts: number; solved: number }

interface TacticsState {
  rating: number;
  played: number;
  streak: number;
  bestStreak: number;
  solvedIds: string[];
  /** Puzzles fallados con su calendario de repaso (FSRS). */
  failed: Record<string, CardState>;
  stats: Record<string, ThemeStat>;
  record: (p: Puzzle, outcome: Outcome) => { delta: number; rating: number };
}

const MAX_SOLVED = 4000;

export const useTactics = create<TacticsState>()(
  persist(
    (set, get) => ({
      rating: START_RATING,
      played: 0,
      streak: 0,
      bestStreak: 0,
      solvedIds: [],
      failed: {},
      stats: {},
      record: (p, outcome) => {
        const s = get();
        const now = Date.now();
        const rated = outcome !== 'assisted';
        const solved = outcome === 'solved';
        const rating = rated ? updateRating(s.rating, p.rating, solved, s.played) : s.rating;

        const stats = { ...s.stats };
        for (const t of p.themes) {
          if (!THEME_BY_KEY[t]) continue;
          const cur = stats[t] ?? { attempts: 0, solved: 0 };
          stats[t] = { attempts: cur.attempts + 1, solved: cur.solved + (solved ? 1 : 0) };
        }

        const failed = { ...s.failed };
        if (outcome === 'failed') failed[p.id] = reviewCard(failed[p.id], 'again', now);
        else if (solved && failed[p.id]) failed[p.id] = reviewCard(failed[p.id], 'good', now);

        const streak = solved ? s.streak + 1 : outcome === 'failed' ? 0 : s.streak;
        set({
          rating,
          played: s.played + (rated ? 1 : 0),
          streak,
          bestStreak: Math.max(s.bestStreak, streak),
          solvedIds: solved && !s.solvedIds.includes(p.id) ? [...s.solvedIds, p.id].slice(-MAX_SOLVED) : s.solvedIds,
          failed,
          stats,
        });
        return { delta: rating - s.rating, rating };
      },
    }),
    { name: 'ajedrez.tactics.v1', version: 1 },
  ),
);

/** Ids de puzzles fallados cuyo repaso ya venció. */
export function dueFailedIds(failed: Record<string, CardState>, now = Date.now()): string[] {
  return Object.entries(failed).filter(([, c]) => c.due <= now).map(([id]) => id);
}
