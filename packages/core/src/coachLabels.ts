import type { MoveClass } from './types';

/** Nombre de cada clasificación para el texto que se le pasa al coach. */
export const CLASS_NAME: Record<MoveClass, string> = {
  best: 'la mejor jugada',
  excellent: 'excelente',
  good: 'buena',
  inaccuracy: 'una imprecisión',
  mistake: 'un error',
  blunder: 'un error grave',
};
