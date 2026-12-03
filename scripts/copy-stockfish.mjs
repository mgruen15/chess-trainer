// Copies the single-threaded Stockfish WASM build into the client's public folder.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';

const src = 'node_modules/stockfish/bin';
const dest = 'client/public/stockfish';
if (existsSync(src)) {
  mkdirSync(dest, { recursive: true });
  for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) copyFileSync(`${src}/${f}`, `${dest}/${f}`);
  console.log('Stockfish copied to', dest);
}
