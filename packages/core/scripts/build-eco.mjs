// Genera src/data/eco.json a partir de los TSV de lichess-org/chess-openings (CC0).
// Uso: node scripts/build-eco.mjs <carpeta con a.tsv ... e.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';

const dir = process.argv[2];
if (!dir) throw new Error('Pasá la carpeta con a.tsv…e.tsv');
const out = {};
let total = 0, skipped = 0;
for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const rows = readFileSync(join(dir, `${f}.tsv`), 'utf8').split(/\r?\n/).slice(1).filter(Boolean);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    total++;
    try {
      const c = new Chess();
      c.loadPgn(pgn);
      const key = c.fen().split(' ').slice(0, 4).join(' ');
      // Si dos aperturas llegan a la misma posición, gana la de nombre más específico (más largo).
      if (!out[key] || name.length > out[key][1].length) out[key] = [eco, name];
    } catch { skipped++; }
  }
}
writeFileSync(new URL('../src/data/eco.json', import.meta.url), JSON.stringify(out));
console.log(`aperturas: ${total}, posiciones únicas: ${Object.keys(out).length}, omitidas: ${skipped}`);
