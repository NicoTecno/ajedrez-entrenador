// Copia el motor Stockfish (lite, un hilo) desde node_modules a public/engine.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve('stockfish/package.json'));
const out = fileURLToPath(new URL('../public/engine/', import.meta.url));
mkdirSync(out, { recursive: true });
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  const src = join(pkgDir, 'bin', f);
  if (!existsSync(src)) throw new Error(`No se encontró ${src}`);
  copyFileSync(src, join(out, f));
}
console.log('Motor Stockfish copiado a public/engine');
