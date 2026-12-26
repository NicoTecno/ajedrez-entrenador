import type { MoveClass } from '@ajedrez/core';

export const CLASS_LABEL: Record<MoveClass, string> = {
  best: 'Mejor',
  excellent: 'Excelente',
  good: 'Buena',
  inaccuracy: 'Imprecisión',
  mistake: 'Error',
  blunder: 'Error grave',
};
export const CLASS_SYMBOL: Record<MoveClass, string> = {
  best: '★', excellent: '!', good: '', inaccuracy: '?!', mistake: '?', blunder: '??',
};
export const CLASS_ORDER: MoveClass[] = ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'];
export const classColor = (c: MoveClass) => `var(--c-${c})`;
