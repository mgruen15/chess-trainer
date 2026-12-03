import type { CardState, Color, GameRecord, RepertoireDetail, RepertoireSummary, ReviewResult, Stats } from '../../shared/types.ts';
import type { ReviewMode } from '../../shared/srs.ts';

export interface StudyChapter {
  key: string;
  name: string;
  orientation: Color;
  suggested: boolean;
  moves: number;
  lines: number;
  maxPlies: number;
  commentPct: number;
  customStart: boolean;
}

export interface StudyPreview {
  name: string;
  suggestedColor: Color;
  url: string;
  author: string | null;
  chapters: StudyChapter[];
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  repertoires: () => req<RepertoireSummary[]>('GET', '/api/repertoires'),
  repertoire: (id: number) => req<RepertoireDetail>('GET', `/api/repertoires/${id}`),
  rename: (id: number, name: string) => req('PATCH', `/api/repertoires/${id}`, { name }),
  deleteRepertoire: (id: number) => req('DELETE', `/api/repertoires/${id}`),
  resetProgress: (id: number) => req('POST', `/api/repertoires/${id}/reset`),
  importPgn: (name: string, color: Color, pgn: string) =>
    req<{ id: number; chapters: number; warnings: string[] }>('POST', '/api/repertoires/pgn', { name, color, pgn }),
  lichessPreview: (url: string) => req<StudyPreview>('POST', '/api/lichess/preview', { url }),
  lichessImport: (url: string, color: Color, name: string, chapters?: string[]) =>
    req<{ id: number; chapters: number; warnings: string[] }>('POST', '/api/lichess/import', { url, color, name, chapters }),
  review: (id: number, mode: ReviewMode, results: ReviewResult[]) =>
    req<Record<string, CardState>>('POST', `/api/repertoires/${id}/reviews`, { mode, results }),
  stats: () => req<Stats>('GET', '/api/stats'),
  notes: () => req<Record<string, string>>('GET', '/api/notes'),
  saveNote: (key: string, text: string) => req('PUT', '/api/notes', { key, text }),
  games: () => req<GameRecord[]>('GET', '/api/games'),
  saveGame: (g: Omit<GameRecord, 'id' | 'createdAt'>) => req<{ id: number }>('POST', '/api/games', g),
  deleteGame: (id: number) => req('DELETE', `/api/games/${id}`),
};
