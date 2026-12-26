// Genera src/data/puzzles.json a partir de lichess_db_puzzle.csv.zst (CC0, https://database.lichess.org/#puzzles).
// Uso: node scripts/build-puzzles.mjs <ruta al .csv.zst> [K por tema y franja = 80]
// Requiere Node con zlib.createZstdDecompress (Node 24+).
import { readFileSync, writeFileSync } from 'node:fs';
import zlib from 'node:zlib';

const file = process.argv[2];
const K = Number(process.argv[3] ?? 80);
if (!file) throw new Error('Pasá la ruta al archivo lichess_db_puzzle.csv.zst');

// Temas que usa la app (ver src/puzzles.ts).
const THEMES = new Set([
  'fork', 'pin', 'skewer', 'discoveredAttack', 'deflection', 'attraction', 'interference', 'clearance', 'xRayAttack',
  'hangingPiece', 'trappedPiece', 'intermezzo', 'quietMove', 'zugzwang', 'capturingDefender', 'advancedPawn',
  'promotion', 'underPromotion', 'enPassant',
  'kingsideAttack', 'queensideAttack', 'attackingF2F7', 'exposedKing', 'doubleCheck', 'sacrifice',
  'mateIn1', 'mateIn2', 'mateIn3', 'mateIn4', 'backRankMate', 'smotheredMate', 'anastasiaMate', 'arabianMate',
  'bodenMate', 'doubleBishopMate', 'dovetailMate', 'hookMate',
  'defensiveMove', 'equality',
  'endgame', 'pawnEndgame', 'rookEndgame', 'bishopEndgame', 'knightEndgame', 'queenEndgame', 'queenRookEndgame',
  'long', 'veryLong', 'masterVsMaster', 'superGM',
]);
const BUCKETS = [1000, 1400, 1800, 2200]; // < 1000, 1000-1399, 1400-1799, 1800-2199, 2200+
const bucketOf = (r) => BUCKETS.findIndex((b) => r < b) === -1 ? BUCKETS.length : BUCKETS.findIndex((b) => r < b);

const better = (a, b) => b.pop - a.pop || b.plays - a.plays; // popularidad, luego jugadas
const pools = new Map();

/**
 * El .zst de Lichess está hecho con pzstd: una secuencia de bloques, cada uno precedido por un "skippable frame"
 * (magic 0x184D2A5x, 4 bytes de payload = tamaño comprimido del bloque). Node no lee eso de corrido,
 * así que se recorre bloque por bloque y se descomprime cada uno por separado.
 */
function* lines(path) {
  const buf = readFileSync(path);
  let off = 0, carry = '';
  while (off < buf.length) {
    const magic = buf.readUInt32LE(off);
    let end;
    if (((magic & 0xfffffff0) >>> 0) === 0x184d2a50) {
      const size = buf.readUInt32LE(off + 4);
      const chunkSize = size >= 4 ? buf.readUInt32LE(off + 8) : 0;
      off += 8 + size;
      end = chunkSize ? Math.min(off + chunkSize, buf.length) : buf.length;
    } else end = buf.length; // un único frame sin skippable
    const text = carry + zlib.zstdDecompressSync(buf.subarray(off, end)).toString('utf8');
    off = end;
    const parts = text.split('\n');
    carry = parts.pop() ?? '';
    for (const l of parts) yield l.endsWith('\r') ? l.slice(0, -1) : l;
  }
  if (carry) yield carry;
}

let n = 0, kept = 0, first = true;
for (const line of lines(file)) {
  if (first) { first = false; continue; }
  const c = line.split(',');
  if (c.length < 8) continue;
  n++;
  const [id, fen, moves, rating, rd, pop, plays, themes] = c;
  const row = { id, fen, moves, rating: +rating, themes, pop: +pop, plays: +plays };
  if (+rd > 90 || row.plays < 500 || row.pop < 70) continue; // solo puzzles estables y bien valorados
  const b = bucketOf(row.rating);
  for (const t of themes.split(' ')) {
    if (!THEMES.has(t)) continue;
    const key = `${t}|${b}`;
    let arr = pools.get(key);
    if (!arr) pools.set(key, (arr = []));
    arr.push(row);
    if (arr.length > K * 3) { arr.sort(better); arr.length = K; }
  }
}
const chosen = new Map();
const perTheme = {};
for (const [key, arr] of pools) {
  arr.sort(better);
  for (const r of arr.slice(0, K)) chosen.set(r.id, r);
  const t = key.split('|')[0];
  perTheme[t] = (perTheme[t] ?? 0) + Math.min(arr.length, K);
}
const rows = [...chosen.values()].sort((a, b) => a.rating - b.rating).map((r) => [r.id, r.fen, r.moves, r.rating, r.themes]);
writeFileSync(new URL('../src/data/puzzles.json', import.meta.url), JSON.stringify(rows));
console.log(`leídos: ${n}, elegidos: ${rows.length}`);
console.log(Object.entries(perTheme).sort((a, b) => a[1] - b[1]).slice(0, 12).map(([t, c]) => `${t}:${c}`).join('  '), '(los temas con menos puzzles)');
