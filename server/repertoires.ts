import { db, transaction } from './db.ts';
import { moveKey, parsePgn, trainingTree, userMoves } from '../shared/pgn.ts';
import { schedule, type ReviewMode } from '../shared/srs.ts';
import type { CardState, Chapter, ChapterTree, Color, RepertoireDetail, RepertoireSummary, ReviewResult } from '../shared/types.ts';

interface RepRow {
  id: number;
  name: string;
  color: Color;
  description: string;
  source: string;
  source_url: string | null;
  created_at: number;
}

interface CardRow {
  key: string;
  level: number;
  due_at: number;
  reps: number;
  lapses: number;
  last_reviewed_at: number | null;
}

function toCard(r: CardRow): CardState {
  return { key: r.key, level: r.level, dueAt: r.due_at, reps: r.reps, lapses: r.lapses, lastReviewedAt: r.last_reviewed_at };
}

function loadChapters(repId: number): Chapter[] {
  const rows = db.prepare('SELECT id, idx, name, tree_json FROM chapters WHERE repertoire_id = ? ORDER BY idx').all(repId) as unknown as {
    id: number; idx: number; name: string; tree_json: string;
  }[];
  return rows.map((r) => ({ id: r.id, idx: r.idx, name: r.name, tree: JSON.parse(r.tree_json) as ChapterTree }));
}

function loadCards(repId: number): Record<string, CardState> {
  const rows = db.prepare('SELECT key, level, due_at, reps, lapses, last_reviewed_at FROM cards WHERE repertoire_id = ?').all(repId) as unknown as CardRow[];
  return Object.fromEntries(rows.map((r) => [r.key, toCard(r)]));
}

/** Distinct moves the trainee has to know in this repertoire. */
function repertoireKeys(color: Color, chapters: Chapter[]): Set<string> {
  const keys = new Set<string>();
  for (const ch of chapters) for (const n of userMoves(trainingTree(ch.tree, color), color)) keys.add(moveKey(n));
  return keys;
}

function summarize(row: RepRow, chapters: Chapter[], cards: Record<string, CardState>): RepertoireSummary {
  const now = Date.now();
  const keys = repertoireKeys(row.color, chapters);
  let learned = 0;
  let due = 0;
  for (const k of keys) {
    const c = cards[k];
    if (c && c.level > 0) {
      learned++;
      if (c.dueAt <= now) due++;
    }
  }
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    description: row.description,
    source: row.source,
    sourceUrl: row.source_url,
    createdAt: row.created_at,
    chapterCount: chapters.length,
    totalCards: keys.size,
    learnedCards: learned,
    dueCards: due,
  };
}

export function listRepertoires(): RepertoireSummary[] {
  const rows = db.prepare('SELECT * FROM repertoires ORDER BY created_at, id').all() as unknown as RepRow[];
  return rows.map((r) => summarize(r, loadChapters(r.id), loadCards(r.id)));
}

export function getRepertoire(id: number): RepertoireDetail | null {
  const row = db.prepare('SELECT * FROM repertoires WHERE id = ?').get(id) as unknown as RepRow | undefined;
  if (!row) return null;
  const chapters = loadChapters(id);
  const cards = loadCards(id);
  return { ...summarize(row, chapters, cards), chapters, cards };
}

export interface CreateInput {
  name: string;
  color: Color;
  description?: string;
  source: string;
  sourceUrl?: string | null;
  seedId?: string;
  pgn: string;
  /** Only import these chapters (see chapterKey). Empty or missing = all chapters. */
  chapterKeys?: string[];
}

/** Stable chapter identifier: the Lichess chapter id when present, otherwise the position in the PGN. */
export function chapterKey(headers: Record<string, string>, index: number): string {
  return headers.ChapterURL?.split('/').pop() || `#${index}`;
}

export function createRepertoire(input: CreateInput): { id: number; chapters: number; warnings: string[] } {
  const wanted = input.chapterKeys?.length ? new Set(input.chapterKeys) : null;
  const games = parsePgn(input.pgn).filter((g, i) => !wanted || wanted.has(chapterKey(g.headers, i)));
  if (games.length === 0) throw new Error(wanted ? 'None of the selected chapters contain moves.' : 'No moves found in the PGN.');
  const warnings = games.flatMap((g, i) => g.warnings.map((w) => `Chapter ${i + 1}: ${w}`));
  const id = transaction(() => {
    const res = db
      .prepare('INSERT INTO repertoires (name, color, description, source, source_url, seed_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(input.name, input.color, input.description ?? '', input.source, input.sourceUrl ?? null, input.seedId ?? null, Date.now());
    const repId = Number(res.lastInsertRowid);
    const ins = db.prepare('INSERT INTO chapters (repertoire_id, idx, name, tree_json) VALUES (?, ?, ?, ?)');
    games.forEach((g, i) => {
      const h = g.headers;
      const name = h.ChapterName || (h.Event && h.Event !== '?' ? h.Event.replace(/^.*?:\s*/, '') : '') || `Chapter ${i + 1}`;
      ins.run(repId, i, name, JSON.stringify(g.tree));
    });
    return repId;
  });
  return { id, chapters: games.length, warnings };
}

export function deleteRepertoire(id: number): boolean {
  return db.prepare('DELETE FROM repertoires WHERE id = ?').run(id).changes > 0;
}

export function renameRepertoire(id: number, name: string, description?: string): void {
  db.prepare('UPDATE repertoires SET name = ?, description = COALESCE(?, description) WHERE id = ?').run(name, description ?? null, id);
}

export function recordReviews(repId: number, mode: ReviewMode, results: ReviewResult[]): Record<string, CardState> {
  const cards = loadCards(repId);
  const now = Date.now();
  const updated: Record<string, CardState> = {};
  transaction(() => {
    const upsert = db.prepare(`
      INSERT INTO cards (repertoire_id, key, level, due_at, reps, lapses, last_reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (repertoire_id, key) DO UPDATE SET
        level = excluded.level, due_at = excluded.due_at, reps = excluded.reps,
        lapses = excluded.lapses, last_reviewed_at = excluded.last_reviewed_at`);
    const log = db.prepare('INSERT INTO reviews (repertoire_id, key, correct, mode, created_at) VALUES (?, ?, ?, ?, ?)');
    for (const r of results) {
      const next = schedule(updated[r.key] ?? cards[r.key], r.key, r.correct, mode, now);
      updated[r.key] = next;
      upsert.run(repId, r.key, next.level, next.dueAt, next.reps, next.lapses, next.lastReviewedAt);
      log.run(repId, r.key, r.correct ? 1 : 0, mode, now);
    }
  });
  return updated;
}

export function resetProgress(repId: number): void {
  db.prepare('DELETE FROM cards WHERE repertoire_id = ?').run(repId);
}
