import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../db.ts';
import { createRepertoire } from '../repertoires.ts';
import type { Color } from '../../shared/types.ts';

const here = dirname(fileURLToPath(import.meta.url));

export const SEEDS: { id: string; file: string; name: string; color: Color; description: string }[] = [
  {
    id: 'italian',
    file: 'italian.pgn',
    name: 'Italian Game',
    color: 'white',
    description: '1.e4 e5 2.Nf3 Nc6 3.Bc4: a calm, classical repertoire with c3, d3 and the Nbd2-f1-g3 maneuver.',
  },
  {
    id: 'london',
    file: 'london.pgn',
    name: 'London System',
    color: 'white',
    description: '1.d4 and 2.Bf4: one reliable setup against almost everything Black can play.',
  },
  {
    id: 'caro-kann',
    file: 'caro-kann.pgn',
    name: 'Caro-Kann Defence',
    color: 'black',
    description: '1.e4 c6: a solid answer to 1.e4. Advance, Classical, Exchange, Panov and Two Knights.',
  },
];

/** Inserts built-in courses that are not in the database yet (deleted ones stay deleted). */
export function seedIfNeeded(): void {
  db.exec('CREATE TABLE IF NOT EXISTS seeds_applied (id TEXT PRIMARY KEY)');
  for (const s of SEEDS) {
    const done = db.prepare('SELECT 1 FROM seeds_applied WHERE id = ?').get(s.id);
    if (done) continue;
    const pgn = readFileSync(join(here, s.file), 'utf8');
    const out = createRepertoire({ name: s.name, color: s.color, description: s.description, source: 'builtin', seedId: s.id, pgn });
    if (out.warnings.length) console.warn(`Seed ${s.id}:`, out.warnings);
    db.prepare('INSERT INTO seeds_applied (id) VALUES (?)').run(s.id);
  }
}
