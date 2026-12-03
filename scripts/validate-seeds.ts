// Parses the built-in courses and reports illegal moves or parse warnings.
import { readFileSync, readdirSync } from 'node:fs';
import { parsePgn, allLines, userMoves } from '../shared/pgn.ts';

let failed = false;
for (const f of readdirSync('server/seed').filter((f) => f.endsWith('.pgn'))) {
  const games = parsePgn(readFileSync(`server/seed/${f}`, 'utf8'));
  for (const g of games) {
    const color = g.headers.Orientation === 'black' ? 'black' : 'white';
    const lines = allLines(g.tree);
    console.log(`${f} | ${g.headers.ChapterName} | ${lines.length} lines | ${userMoves(g.tree, color).length} moves to learn | ends: ${lines.map((l) => l.at(-1)!.san).join(', ')}`);
    if (g.warnings.length) { failed = true; console.error('  WARN', g.warnings); }
  }
}
process.exit(failed ? 1 : 0);
