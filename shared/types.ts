export type Color = 'white' | 'black';

export interface Arrow {
  from: string;
  to: string;
  color: string;
}

export interface Highlight {
  square: string;
  color: string;
}

/** A single move in a repertoire tree. */
export interface MoveNode {
  id: string;
  san: string;
  uci: string;
  /** FEN before the move was played. */
  fenBefore: string;
  /** FEN after the move was played. */
  fen: string;
  /** 1-based ply number (1 = White's first move). */
  ply: number;
  comment?: string;
  nags?: number[];
  arrows?: Arrow[];
  highlights?: Highlight[];
  children: MoveNode[];
}

export interface ChapterTree {
  startFen: string;
  comment?: string;
  arrows?: Arrow[];
  highlights?: Highlight[];
  children: MoveNode[];
}

export interface Chapter {
  id: number;
  idx: number;
  name: string;
  tree: ChapterTree;
}

export interface CardState {
  key: string;
  level: number;
  dueAt: number;
  reps: number;
  lapses: number;
  lastReviewedAt: number | null;
}

export interface RepertoireSummary {
  id: number;
  name: string;
  color: Color;
  description: string;
  source: string;
  sourceUrl: string | null;
  createdAt: number;
  chapterCount: number;
  totalCards: number;
  learnedCards: number;
  dueCards: number;
}

export interface RepertoireDetail extends RepertoireSummary {
  chapters: Chapter[];
  cards: Record<string, CardState>;
}

export interface ReviewResult {
  key: string;
  correct: boolean;
}

export interface Stats {
  streak: number;
  reviewsToday: number;
  accuracy30d: number | null;
  totalLearned: number;
  totalDue: number;
  activity: { day: string; count: number }[];
}

export interface GameRecord {
  id: number;
  pgn: string;
  result: string;
  userColor: Color;
  engineLevel: number;
  opening: string | null;
  createdAt: number;
}
