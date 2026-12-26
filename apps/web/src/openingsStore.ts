import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  buildRepertoire, reviewCard, starterLines,
  type CardState, type Grade, type LineDef, type Repertoire, type Side,
} from '@ajedrez/core';

interface OpeningsState {
  customLines: LineDef[];
  cards: Record<string, CardState>;
  newPerSession: number;
  addLine: (l: Omit<LineDef, 'id' | 'custom'>) => void;
  removeLine: (id: string) => void;
  rate: (cardId: string, grade: Grade) => CardState;
  setNewPerSession: (n: number) => void;
  resetProgress: (side: Side) => void;
}

export const useOpenings = create<OpeningsState>()(
  persist(
    (set, get) => ({
      customLines: [],
      cards: {},
      newPerSession: 10,
      addLine: (l) =>
        set((s) => ({ customLines: [...s.customLines, { ...l, id: `c-${Date.now().toString(36)}`, custom: true }] })),
      removeLine: (id) => set((s) => ({ customLines: s.customLines.filter((l) => l.id !== id) })),
      rate: (cardId, grade) => {
        const next = reviewCard(get().cards[cardId], grade, Date.now());
        set((s) => ({ cards: { ...s.cards, [cardId]: next } }));
        return next;
      },
      setNewPerSession: (n) => set({ newPerSession: n }),
      resetProgress: (side) =>
        set((s) => ({ cards: Object.fromEntries(Object.entries(s.cards).filter(([id]) => !id.startsWith(`${side}:`))) })),
    }),
    { name: 'ajedrez.openings.v1', version: 1 },
  ),
);

/** Repertorios de blancas y negras = líneas iniciales + las propias. */
export function useRepertoires(): Record<Side, Repertoire> {
  const custom = useOpenings((s) => s.customLines);
  return useMemo(
    () => ({
      w: buildRepertoire('w', 'Repertorio con blancas', 'w', [...starterLines('w'), ...custom.filter((l) => l.side === 'w')]),
      b: buildRepertoire('b', 'Repertorio con negras', 'b', [...starterLines('b'), ...custom.filter((l) => l.side === 'b')]),
    }),
    [custom],
  );
}
