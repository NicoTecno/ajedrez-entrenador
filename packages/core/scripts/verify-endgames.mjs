// Verifica con Stockfish que cada final de src/data/endgames.json cumple su objetivo ("win" o "draw").
// Uso: node scripts/verify-endgames.mjs [profundidad = 20]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const depth = Number(process.argv[2] ?? 20);
const defs = JSON.parse(readFileSync(new URL('../src/data/endgames.json', import.meta.url), 'utf8'));

// Una sola instancia del motor para todas las posiciones.
let onLine = () => {};
const sf = require('stockfish')('lite-single', (line) => onLine(line));
sf.processCommand('uci');

function evaluate(fen) {
  return new Promise((resolve) => {
    let last = null;
    onLine = (line) => {
      const m = /score (cp|mate) (-?\d+)/.exec(line);
      if (line.startsWith('info') && / depth \d+ /.test(line) && m && !/lowerbound|upperbound/.test(line)) last = { kind: m[1], v: +m[2] };
      if (line.startsWith('bestmove')) resolve(last);
    };
    sf.processCommand('ucinewgame');
    sf.processCommand(`position fen ${fen}`);
    sf.processCommand(`go depth ${depth}`);
  });
}

let bad = 0;
for (const d of defs) {
  const sc = await evaluate(d.fen);
  const stm = d.fen.split(' ')[1];
  const sign = stm === d.side ? 1 : -1; // puntuación UCI es del lado que mueve → pasarla al usuario
  const user = sc.kind === 'mate' ? sign * Math.sign(sc.v) * 10000 : sign * sc.v;
  const ok = d.goal === 'win' ? user >= (d.min ?? 300) : Math.abs(user) <= (d.tol ?? 60);
  if (!ok) bad++;
  console.log(`${ok ? 'OK ' : 'MAL'} ${d.id.padEnd(18)} objetivo=${d.goal.padEnd(4)} eval(usuario)=${sc.kind === 'mate' ? 'M' + sign * Math.sign(sc.v) * Math.abs(sc.v) : (user / 100).toFixed(2)}`);
}
console.log(bad ? `\n${bad} posición(es) no cumplen su objetivo` : '\nTodas cumplen su objetivo');
sf.terminate();
process.exit(bad ? 1 : 0);
