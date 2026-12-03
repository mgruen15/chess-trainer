import type { CardState } from './types.ts';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/**
 * Review intervals per level (Chessable-like). Level 0 = not learned yet.
 * After learning a move it is level 1 and comes back after 4 hours.
 */
export const INTERVALS = [0, 4 * HOUR, 1 * DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 90 * DAY, 180 * DAY];
export const MAX_LEVEL = INTERVALS.length - 1;

export function isLearned(card: CardState | undefined): boolean {
  return !!card && card.level > 0;
}

export function isDue(card: CardState | undefined, now = Date.now()): boolean {
  return !!card && card.level > 0 && card.dueAt <= now;
}

export type ReviewMode = 'learn' | 'review' | 'drill';

/** Next card state after a training answer. */
export function schedule(prev: CardState | undefined, key: string, correct: boolean, mode: ReviewMode, now = Date.now()): CardState {
  const base: CardState = prev ?? { key, level: 0, dueAt: now, reps: 0, lapses: 0, lastReviewedAt: null };
  let level = base.level;
  let lapses = base.lapses;
  if (!correct) {
    level = 1;
    if (base.level > 0) lapses++;
  } else if (mode === 'learn' && base.level === 0) {
    level = 1;
  } else if (base.level === 0) {
    level = 1;
  } else if (base.dueAt <= now) {
    level = Math.min(MAX_LEVEL, base.level + 1);
  }
  // Drilling a move that isn't due yet keeps its schedule unless it was missed.
  const reschedule = !correct || level !== base.level || base.level === 0;
  return {
    key,
    level,
    dueAt: reschedule ? now + INTERVALS[level] : base.dueAt,
    reps: base.reps + 1,
    lapses,
    lastReviewedAt: now,
  };
}

export function formatDue(dueAt: number, now = Date.now()): string {
  const d = dueAt - now;
  if (d <= 0) return 'now';
  if (d < HOUR) return `in ${Math.ceil(d / 60_000)} min`;
  if (d < DAY) return `in ${Math.round(d / HOUR)} h`;
  return `in ${Math.round(d / DAY)} d`;
}
