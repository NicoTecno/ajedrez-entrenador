import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Color, GameResult } from '@ajedrez/core';

export type Assist = 'none' | 'hint' | 'live';
export interface CheckupConfig { color: Color | 'random'; levelId: string; assist: Assist }

export interface HistoryEntry {
  id: string;
  date: number;
  levelId: string;
  color: Color;
  result: GameResult;
  reason: string;
  accuracy: number | null;
  acpl: number | null;
  moves: number;
  assisted: number;
  opening?: string;
  pgn: string;
  levelHint: 'up' | 'down' | 'same';
}

interface State {
  config: CheckupConfig;
  history: HistoryEntry[];
  setConfig: (c: Partial<CheckupConfig>) => void;
  add: (e: HistoryEntry) => void;
  clear: () => void;
}

const MAX = 40;

export const useCheckups = create<State>()(
  persist(
    (set) => ({
      config: { color: 'random', levelId: 'n4', assist: 'none' },
      history: [],
      setConfig: (c) => set((s) => ({ config: { ...s.config, ...c } })),
      add: (e) => set((s) => (s.history.some((h) => h.id === e.id) ? s : { history: [e, ...s.history].slice(0, MAX) })),
      clear: () => set({ history: [] }),
    }),
    { name: 'ajedrez.checkup.v1', version: 1 },
  ),
);
