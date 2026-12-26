import { epd } from './epd';

/** Índice EPD → [código ECO, nombre], generado desde lichess-org/chess-openings (CC0). */
export type EcoIndex = Record<string, [string, string]>;
export interface OpeningInfo { eco: string; name: string }

let cache: Promise<EcoIndex> | null = null;
/** Carga diferida: el JSON pesa ~450 KB y no hace falta para arrancar. */
export function loadEco(): Promise<EcoIndex> {
  return (cache ??= import('./data/eco.json').then((m) => m.default as unknown as EcoIndex));
}

export function lookupOpening(idx: EcoIndex, fen: string): OpeningInfo | undefined {
  const e = idx[epd(fen)];
  return e ? { eco: e[0], name: e[1] } : undefined;
}

/** Última apertura con nombre a lo largo de una partida, hasta `uptoIndex` inclusive (fens[0] es la posición inicial). */
export function openingAlong(idx: EcoIndex, fens: string[], uptoIndex: number): OpeningInfo | undefined {
  for (let i = Math.min(uptoIndex, fens.length - 1); i >= 0; i--) {
    const o = lookupOpening(idx, fens[i]!);
    if (o) return o;
  }
  return undefined;
}
