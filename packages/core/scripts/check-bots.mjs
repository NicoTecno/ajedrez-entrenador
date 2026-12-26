// Comprueba que los niveles de src/data/bots.json estén ordenados por fuerza: enfrenta pares de niveles
// (salteados) con Stockfish y muestra el puntaje del más fuerte. No mide Elo humano.
// Uso: node scripts/check-bots.mjs [partidas por par = 4] [tope de movetime en ms = 150]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Chess } from 'chess.js';
const require = createRequire(import.meta.url);
const GAMES = Number(process.argv[2] ?? 4);
const CAP = Number(process.argv[3] ?? 150);
const levels = JSON.parse(readFileSync(new URL('../src/data/bots.json', import.meta.url), 'utf8'));

let onLine = () => {};
const sf = require('stockfish')('lite-single', (l) => onLine(l));
const send = (c) => sf.processCommand(c);
send('uci');

function options(l) {
  const o = { MultiPV: 1 };
  if (l.uciElo) Object.assign(o, { UCI_LimitStrength: true, UCI_Elo: l.uciElo, 'Skill Level': 20 });
  else Object.assign(o, { UCI_LimitStrength: false, 'Skill Level': l.skill ?? 20 });
  return o;
}
function bestmove(fen, l) {
  return new Promise((resolve) => {
    onLine = (line) => { if (line.startsWith('bestmove')) resolve(line.split(' ')[1]); };
    for (const [k, v] of Object.entries(options(l))) send(`setoption name ${k} value ${v}`);
    send(`position fen ${fen}`);
    const mt = Math.min(l.movetime, CAP);
    send(l.depth ? `go depth ${l.depth} movetime ${mt}` : `go movetime ${mt}`);
  });
}
async function play(white, black) {
  const c = new Chess();
  const seen = new Map();
  for (let ply = 0; ply < 240 && !c.isGameOver(); ply++) {
    const key = c.fen().split(' ').slice(0, 4).join(' ');
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (seen.get(key) >= 3) return 0.5;
    const l = c.turn() === 'w' ? white : black;
    let uci;
    if (l.blunder && Math.random() < l.blunder) { const ms = c.moves({ verbose: true }); const m = ms[Math.floor(Math.random() * ms.length)]; uci = m.from + m.to + (m.promotion ?? ''); }
    else uci = await bestmove(c.fen(), l);
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  }
  if (c.isCheckmate()) return c.turn() === 'w' ? 0 : 1; // 1 = ganan blancas
  return 0.5;
}

// pares (más débil, más fuerte)
const pairs = [[0, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 8]];
let bad = 0;
for (const [a, b] of pairs) {
  let strongScore = 0;
  for (let g = 0; g < GAMES; g++) {
    const strongWhite = g % 2 === 0;
    const r = strongWhite ? await play(levels[b], levels[a]) : await play(levels[a], levels[b]);
    strongScore += strongWhite ? r : 1 - r;
  }
  const ok = strongScore > GAMES / 2;
  if (!ok) bad++;
  console.log(`${ok ? 'OK ' : '?? '} ${levels[b].name.padEnd(14)} vs ${levels[a].name.padEnd(14)} → ${strongScore}/${GAMES}`);
}
console.log(bad ? `\n${bad} par(es) sin ventaja clara (con pocas partidas puede ser azar)` : '\nNiveles ordenados por fuerza');
sf.terminate();
process.exit(0);
