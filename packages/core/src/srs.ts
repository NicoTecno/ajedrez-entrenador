import { createEmptyCard, fsrs, Rating, State, type Card } from 'ts-fsrs';
import type { DrillCard } from './repertoire';

export type Grade = 'again' | 'hard' | 'good' | 'easy';

/** Estado FSRS serializable (fechas en ms) para guardar en localStorage/IndexedDB. */
export interface CardState {
  due: number;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: number;
}

const scheduler = fsrs({ request_retention: 0.9 });
const RATING = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy } as const;

const toCard = (s: CardState): Card => ({
  due: new Date(s.due), stability: s.stability, difficulty: s.difficulty, scheduled_days: s.scheduled_days,
  learning_steps: s.learning_steps, reps: s.reps, lapses: s.lapses, state: s.state as State,
  last_review: s.last_review ? new Date(s.last_review) : undefined,
});
const fromCard = (c: Card): CardState => ({
  due: c.due.getTime(), stability: c.stability, difficulty: c.difficulty, scheduled_days: c.scheduled_days,
  learning_steps: c.learning_steps, reps: c.reps, lapses: c.lapses, state: c.state,
  last_review: c.last_review?.getTime(),
});

export function reviewCard(prev: CardState | undefined, grade: Grade, now: number): CardState {
  const card = prev ? toCard(prev) : createEmptyCard(new Date(now));
  return fromCard(scheduler.next(card, new Date(now), RATING[grade]).card);
}

export const isDue = (s: CardState | undefined, now: number) => !!s && s.due <= now;

/** "en 3 días", "en 10 min"… para mostrar tras responder. */
export function dueLabel(s: CardState, now: number): string {
  const min = Math.max(0, Math.round((s.due - now) / 60000));
  if (min < 1) return 'ahora';
  if (min < 60) return `en ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `en ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `en ${d} ${d === 1 ? 'día' : 'días'}`;
  const m = Math.round(d / 30);
  return `en ${m} ${m === 1 ? 'mes' : 'meses'}`;
}

export interface SessionPlan { due: DrillCard[]; fresh: DrillCard[] }

/** Vencidas primero (más atrasadas antes) y luego nuevas en orden de árbol, hasta `newLimit`. */
export function buildSession(
  cards: DrillCard[], states: Record<string, CardState>, now: number, opts: { newLimit: number },
): SessionPlan {
  const due = cards
    .filter((c) => isDue(states[c.id], now))
    .sort((a, b) => states[a.id]!.due - states[b.id]!.due);
  const fresh = cards.filter((c) => !states[c.id]).slice(0, opts.newLimit);
  return { due, fresh };
}

export interface RepStats { total: number; fresh: number; due: number; learned: number }

/** "Aprendida" = estabilidad de al menos 21 días. */
export function repStats(cards: DrillCard[], states: Record<string, CardState>, now: number): RepStats {
  let fresh = 0, due = 0, learned = 0;
  for (const c of cards) {
    const s = states[c.id];
    if (!s) fresh++;
    else {
      if (s.due <= now) due++;
      if (s.stability >= 21) learned++;
    }
  }
  return { total: cards.length, fresh, due, learned };
}
