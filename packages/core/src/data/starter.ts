import type { LineDef, Side } from '../repertoire';

/**
 * Repertorio inicial sugerido: líneas principales y sólidas, cortas a propósito (hasta la jugada 8–10),
 * con las trampas y desvíos más típicos. Es un punto de partida para editar, no teoría definitiva.
 * Blancas: 1.e4 · Negras: 1...e5 contra 1.e4 y Defensa Ortodoxa/Cambridge Springs contra 1.d4.
 */
export const STARTER_LINES: LineDef[] = [
  // ───────────── BLANCAS ─────────────
  {
    id: 'w-italiana', side: 'w', name: 'Italiana (Giuoco Pianissimo)',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6 Bb3 Ba7 Nbd2',
    notes: {
      1: 'Ocupa el centro y abre líneas para el alfil de rey y la dama.',
      3: 'Desarrolla atacando e5: obliga a las negras a defenderlo.',
      5: 'El alfil apunta a f7, el punto más débil del bando negro.',
      7: 'Prepara d4 para tomar el centro con peones.',
      9: 'Plan lento y sólido (Pianissimo): consolidar antes de abrir el juego.',
      13: 'La torre presiona e5 y apoya el avance d4 o el desvío del caballo a g3.',
    },
  },
  {
    id: 'w-legal', side: 'w', name: 'Trampa de Légal (contra Philidor)',
    moves: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#',
    marks: { 4: 'deviation', 8: 'trap', 9: 'refutation' },
    notes: {
      4: 'La Defensa Philidor: sólida pero pasiva. Aprovechamos el alfil clavando el caballo.',
      8: 'Error: g6 ignora el sacrificio. Con ...Be6 o ...Nf6 las negras estaban bien.',
      9: '¡Sacrificio de dama! Si el alfil toma en d1, el rey queda atrapado.',
      13: 'Mate de Légal: caballo y alfil dan mate mientras las propias piezas tapan la huida.',
    },
  },
  {
    id: 'w-petroff', side: 'w', name: 'Petrov: línea principal',
    moves: 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3 Be7 O-O',
    marks: { 4: 'deviation' },
    notes: {
      5: 'Primero capturamos el peón y luego lo defienden con ...d6, nunca ...Nxe4 de inmediato (3...Nxe4?? 4.Qe2).',
      9: 'Recuperamos el centro y la simetría es solo aparente: las blancas tienen la iniciativa.',
    },
  },
  {
    id: 'w-alapin', side: 'w', name: 'Siciliana Alapin: 2...d5',
    moves: 'e4 c5 c3 d5 exd5 Qxd5 d4 Nf6 Nf3 e6 Be2 Nc6 O-O',
    marks: { 2: 'deviation' },
    notes: {
      3: 'Alapin: evitamos la teoría enorme de la Siciliana abierta y preparamos d4.',
      7: 'El centro de peones d4 + piezas bien colocadas compensa el peón aislado futuro.',
    },
  },
  {
    id: 'w-alapin-nf6', side: 'w', name: 'Siciliana Alapin: 2...Nf6',
    moves: 'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6 Bc4 Nb6 Bb5 dxe5 Nxe5',
    marks: { 4: 'deviation' },
    notes: {
      5: 'El caballo negro debe moverse: ganamos espacio con tempo.',
      15: 'El alfil clava el caballo y las blancas obtienen presión sobre c6 y f7.',
    },
  },
  {
    id: 'w-francesa', side: 'w', name: 'Francesa: Variante del Avance',
    moves: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3 c4 Nbd2',
    marks: { 2: 'deviation' },
    notes: {
      5: 'Avance: bloqueamos el alfil de casillas blancas rival y ganamos espacio.',
      7: 'Las negras atacan d4; sostenerlo con c3 y Nf3 es el plan base.',
      11: 'a3 prepara b4 y gana espacio en el flanco de dama frente a ...c4.',
    },
  },
  {
    id: 'w-caro', side: 'w', name: 'Caro-Kann: Variante del Avance',
    moves: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 cxd4 Nxd4',
    marks: { 2: 'deviation' },
    notes: {
      5: 'Ganamos espacio. Las negras sacaron el alfil “malo” fuera de la cadena de peones.',
      11: 'Be3 protege d4 y desarrolla: seguimos con Nxd4 y presionamos el centro.',
    },
  },
  {
    id: 'w-escandinava', side: 'w', name: 'Escandinava: 3.Nc3',
    moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2',
    marks: { 2: 'deviation' },
    notes: {
      5: 'Ganamos tiempo atacando la dama negra con el desarrollo.',
      13: 'Bd2 desarrolla y se aparta de la clavada Qa5-Nc3.',
    },
  },

  // ───────────── NEGRAS ─────────────
  {
    id: 'b-italiana', side: 'b', name: 'Italiana (Giuoco Pianissimo)',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6 Bb3 Ba7',
    notes: {
      2: 'Copiamos la ocupación central: simetría y desarrollo rápido.',
      6: 'El alfil apunta a f2 y refleja la jugada rival.',
      16: 'Retiramos el alfil de la diagonal con tempo y mantenemos la presión sobre f2.',
    },
  },
  {
    id: 'b-evans', side: 'b', name: 'Gambito Evans: aceptado',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 d6 Qb3 Qd7 dxe5 Bb6',
    marks: { 7: 'deviation' },
    notes: {
      7: 'El Gambito Evans sacrifica un peón por tiempo. Lo aceptamos y devolvemos el material con calma si hace falta.',
      12: 'd6 refuerza e5 y evita sorpresas con d5.',
      14: 'Qd7 defiende f7 y prepara Bb6 para sostener el peón de e5.',
    },
  },
  {
    id: 'b-escocesa', side: 'b', name: 'Escocesa: 4...Bc5',
    moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Be3 Qf6 c3 Nge7 Bc4 Ne5',
    marks: { 5: 'deviation' },
    notes: {
      8: 'Bc5 ataca el caballo de d4: las negras obtienen desarrollo activo.',
      10: 'La dama refuerza el ataque sobre d4 y c3 queda como tema central.',
    },
  },
  {
    id: 'b-berlin', side: 'b', name: 'Ruy López: Berlín',
    moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8',
    marks: { 5: 'deviation' },
    notes: {
      6: 'La Defensa Berlín: muy sólida; evita las complicaciones del Ruy López clásico.',
      16: 'Final de Berlín: pierden el enroque pero tienen la pareja de alfiles y estructura firme.',
    },
  },
  {
    id: 'b-cambridge', side: 'b', name: 'Gambito de Dama Declinado: Cambridge Springs',
    moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 e3 c6 Nf3 Qa5 Nd2 Bb4 Qc2 O-O',
    notes: {
      2: 'Contra 1.d4 respondemos tomando el centro con ...d5.',
      4: 'Declinamos el gambito con ...e6: estructura sólida.',
      8: 'Nbd7 prepara el contraataque c6 + Qa5 y el alfil b4 contra la clavada.',
      12: 'Qa5 clava al caballo de c3 contra el alfil de g5: el plan de Cambridge Springs.',
    },
  },
  {
    id: 'b-elefante', side: 'b', name: 'Trampa del Elefante',
    moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 Nxd5 Nxd5 Bxd8 Bb4+ Qd2 Bxd2+ Kxd2 Kxd8',
    marks: { 9: 'deviation', 11: 'trap', 12: 'refutation' },
    notes: {
      11: '¡Error! Parece ganar un peón, pero deja la dama en una celada.',
      12: 'Capturamos primero el caballo: Bxd8 parece ganar la dama pero no puede.',
      14: 'Jaque que descubre el truco: tras Qd2 Bxd2+ ya recuperamos la dama.',
      18: 'Resultado: las negras ganan una pieza completa a cambio de un peón.',
    },
  },
];

export const starterLines = (side: Side): LineDef[] => STARTER_LINES.filter((l) => l.side === side);
