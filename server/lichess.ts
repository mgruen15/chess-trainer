import { chapterStats, looksLikeRepertoire, parsePgn, type ChapterStats } from '../shared/pgn.ts';
import { chapterKey } from './repertoires.ts';
import type { Color } from '../shared/types.ts';

export interface LichessStudy {
  studyId: string;
  chapterId: string | null;
  pgn: string;
  name: string;
  suggestedColor: Color;
  url: string;
  author: string | null;
  chapters: (ChapterStats & { key: string; name: string; orientation: Color; suggested: boolean })[];
}

/** Accepts https://lichess.org/study/<id> or https://lichess.org/study/<id>/<chapterId>. */
export function parseStudyUrl(input: string): { studyId: string; chapterId: string | null } | null {
  const m = /lichess\.org\/study\/([A-Za-z0-9]{8})(?:\/([A-Za-z0-9]{8}))?/.exec(input.trim());
  if (m) return { studyId: m[1], chapterId: m[2] ?? null };
  if (/^[A-Za-z0-9]{8}$/.test(input.trim())) return { studyId: input.trim(), chapterId: null };
  return null;
}

export async function fetchStudy(input: string): Promise<LichessStudy> {
  const ref = parseStudyUrl(input);
  if (!ref) throw new Error('That does not look like a Lichess study link (expected lichess.org/study/…).');
  const path = ref.chapterId ? `${ref.studyId}/${ref.chapterId}` : ref.studyId;
  const url = `https://lichess.org/api/study/${path}.pgn?comments=true&variations=true&clocks=false&orientation=true`;
  const res = await fetch(url, { headers: { Accept: 'application/x-chess-pgn', 'User-Agent': 'chess-trainer-app' } });
  if (res.status === 404) throw new Error('Study not found. Is it public (or unlisted)? Private studies cannot be imported.');
  if (res.status === 429) throw new Error('Lichess rate limit hit. Please wait a minute and try again.');
  if (!res.ok) throw new Error(`Lichess answered with HTTP ${res.status}.`);
  const pgn = await res.text();
  const games = parsePgn(pgn);
  if (games.length === 0) throw new Error('The study contains no moves.');

  const first = games[0].headers;
  const name = first.StudyName || first.Event?.split(':')[0]?.trim() || 'Lichess study';
  const orientations = games.map((g) => (g.headers.Orientation === 'black' ? 'black' : 'white'));
  const blacks = orientations.filter((o) => o === 'black').length;
  // Prefer a Lichess account link from any chapter; authors sometimes overwrite the field with a plain name.
  const annotators = games.map((g) => g.headers.Annotator).filter(Boolean);
  const author =
    annotators.map((a) => /lichess\.org\/@\/([\w-]+)/.exec(a)?.[1]).find(Boolean) ??
    annotators.find((a) => !a.includes('/')) ??
    null;
  const chapters = games.map((g, i) => {
    const stats = chapterStats(g.tree);
    const name = g.headers.ChapterName || `Chapter ${i + 1}`;
    return {
      key: chapterKey(g.headers, i),
      name,
      orientation: (g.headers.Orientation === 'black' ? 'black' : 'white') as Color,
      suggested: looksLikeRepertoire(name, stats),
      ...stats,
    };
  });
  return {
    ...ref,
    pgn,
    author,
    chapters,
    name: ref.chapterId ? `${name}: ${first.ChapterName ?? ''}`.replace(/:\s*$/, '') : name,
    suggestedColor: blacks > orientations.length / 2 ? 'black' : 'white',
    url: `https://lichess.org/study/${path}`,
  };
}
