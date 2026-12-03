import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { db } from './db.ts';
import {
  createRepertoire, deleteRepertoire, getRepertoire, listRepertoires, recordReviews, renameRepertoire, resetProgress,
} from './repertoires.ts';
import { fetchStudy } from './lichess.ts';
import { seedIfNeeded } from './seed/index.ts';
import type { Color, GameRecord, Stats } from '../shared/types.ts';

const PORT = Number(process.env.API_PORT ?? 3001);
const app = express();
app.use(express.json({ limit: '10mb' }));

const wrap = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve(fn(req, res)).catch(next);
};
const isColor = (c: unknown): c is Color => c === 'white' || c === 'black';

// ---------- Repertoires ----------
app.get('/api/repertoires', (_req, res) => {
  res.json(listRepertoires());
});

app.get('/api/repertoires/:id', (req, res) => {
  const rep = getRepertoire(Number(req.params.id));
  if (!rep) return void res.status(404).json({ error: 'Repertoire not found' });
  res.json(rep);
});

app.patch('/api/repertoires/:id', (req, res) => {
  const { name, description } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) return void res.status(400).json({ error: 'Name required' });
  renameRepertoire(Number(req.params.id), name.trim(), typeof description === 'string' ? description : undefined);
  res.json({ ok: true });
});

app.delete('/api/repertoires/:id', (req, res) => {
  res.json({ ok: deleteRepertoire(Number(req.params.id)) });
});

app.post('/api/repertoires/:id/reset', (req, res) => {
  resetProgress(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/repertoires/pgn', (req, res) => {
  const { name, color, pgn, description } = req.body ?? {};
  if (!isColor(color) || typeof pgn !== 'string' || !pgn.trim()) {
    return void res.status(400).json({ error: 'Color and PGN are required.' });
  }
  const out = createRepertoire({ name: (name || 'My repertoire').trim(), color, description, source: 'pgn', pgn });
  res.json(out);
});

app.post('/api/lichess/preview', wrap(async (req, res) => {
  const study = await fetchStudy(String(req.body?.url ?? ''));
  res.json({ name: study.name, suggestedColor: study.suggestedColor, url: study.url, author: study.author, chapters: study.chapters });
}));

app.post('/api/lichess/import', wrap(async (req, res) => {
  const { url, color, name, chapters } = req.body ?? {};
  const study = await fetchStudy(String(url ?? ''));
  const chapterKeys = Array.isArray(chapters) ? chapters.filter((c: unknown): c is string => typeof c === 'string') : undefined;
  const out = createRepertoire({
    name: (typeof name === 'string' && name.trim()) || study.name,
    color: isColor(color) ? color : study.suggestedColor,
    description: `Lichess study${study.author ? ` by ${study.author}` : ''}.${chapterKeys?.length ? ` ${chapterKeys.length} of ${study.chapters.length} chapters imported.` : ''}`,
    source: 'lichess',
    sourceUrl: study.url,
    pgn: study.pgn,
    chapterKeys,
  });
  res.json(out);
}));

// ---------- Training ----------
app.post('/api/repertoires/:id/reviews', (req, res) => {
  const { mode, results } = req.body ?? {};
  if (!['learn', 'review', 'drill'].includes(mode) || !Array.isArray(results)) {
    return void res.status(400).json({ error: 'mode and results required' });
  }
  const clean = results
    .filter((r: unknown): r is { key: string; correct: boolean } => !!r && typeof (r as { key: unknown }).key === 'string')
    .map((r) => ({ key: r.key, correct: !!r.correct }));
  res.json(recordReviews(Number(req.params.id), mode, clean));
});

app.get('/api/stats', (_req, res) => {
  const reps = listRepertoires();
  const activity = db.prepare(`
    SELECT date(created_at / 1000, 'unixepoch', 'localtime') AS day, COUNT(*) AS count
    FROM reviews WHERE created_at >= ? GROUP BY day ORDER BY day`).all(Date.now() - 371 * 86400_000) as unknown as { day: string; count: number }[];
  const days = new Set(activity.map((a) => a.day));
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const cursor = new Date();
  const today = fmt(cursor);
  if (!days.has(today)) cursor.setDate(cursor.getDate() - 1); // streak survives until the end of today
  let streak = 0;
  while (days.has(fmt(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  const acc = db.prepare('SELECT AVG(correct) AS a, COUNT(*) AS n FROM reviews WHERE created_at >= ? AND mode != ?')
    .get(Date.now() - 30 * 86400_000, 'learn') as unknown as { a: number | null; n: number };
  const stats: Stats = {
    streak,
    reviewsToday: activity.find((a) => a.day === today)?.count ?? 0,
    accuracy30d: acc.n > 0 ? acc.a : null,
    totalLearned: reps.reduce((s, r) => s + r.learnedCards, 0),
    totalDue: reps.reduce((s, r) => s + r.dueCards, 0),
    activity,
  };
  res.json(stats);
});

// ---------- Personal notes ----------
app.get('/api/notes', (_req, res) => {
  const rows = db.prepare('SELECT key, text FROM notes').all() as unknown as { key: string; text: string }[];
  res.json(Object.fromEntries(rows.map((r) => [r.key, r.text])));
});

app.put('/api/notes', (req, res) => {
  const { key, text } = req.body ?? {};
  if (typeof key !== 'string') return void res.status(400).json({ error: 'key required' });
  if (!text || !String(text).trim()) db.prepare('DELETE FROM notes WHERE key = ?').run(key);
  else {
    db.prepare(`INSERT INTO notes (key, text, updated_at) VALUES (?, ?, ?)
      ON CONFLICT (key) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at`).run(key, String(text), Date.now());
  }
  res.json({ ok: true });
});

// ---------- Games ----------
app.get('/api/games', (_req, res) => {
  const rows = db.prepare('SELECT * FROM games ORDER BY created_at DESC LIMIT 50').all() as unknown as {
    id: number; pgn: string; result: string; user_color: Color; engine_level: number; opening: string | null; created_at: number;
  }[];
  const games: GameRecord[] = rows.map((r) => ({
    id: r.id, pgn: r.pgn, result: r.result, userColor: r.user_color, engineLevel: r.engine_level, opening: r.opening, createdAt: r.created_at,
  }));
  res.json(games);
});

app.post('/api/games', (req, res) => {
  const { pgn, result, userColor, engineLevel, opening } = req.body ?? {};
  if (typeof pgn !== 'string' || !isColor(userColor)) return void res.status(400).json({ error: 'pgn and userColor required' });
  const r = db.prepare('INSERT INTO games (pgn, result, user_color, engine_level, opening, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(pgn, String(result ?? '*'), userColor, Number(engineLevel ?? 0), opening ?? null, Date.now());
  res.json({ id: Number(r.lastInsertRowid) });
});

app.delete('/api/games/:id', (req, res) => {
  db.prepare('DELETE FROM games WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ---------- Backup ----------
app.get('/api/export', (_req, res) => {
  const dump = Object.fromEntries(
    ['repertoires', 'chapters', 'cards', 'reviews', 'notes', 'games'].map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all()]),
  );
  res.setHeader('Content-Disposition', `attachment; filename="chess-trainer-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(dump);
});

// ---------- Static client (production) ----------
const dist = resolve('dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  res.status(400).json({ error: err.message });
});

seedIfNeeded();
app.listen(PORT, () => console.log(`Chess Trainer server on http://localhost:${PORT}`));
