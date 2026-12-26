/** Clave de posición: FEN sin contadores de jugadas. Dos posiciones iguales por transposición comparten EPD. */
export function epd(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}
