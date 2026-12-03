import { allNodes, isBadMove, positionKey } from '../../../shared/pgn.ts';
import type { MoveNode, RepertoireDetail } from '../../../shared/types.ts';

export interface BookEntry {
  repId: number;
  repName: string;
  chapterName: string;
  node: MoveNode;
}

/** Position (FEN without counters) → repertoire moves from that position. */
export type Book = Map<string, BookEntry[]>;

export function buildBook(reps: RepertoireDetail[]): Book {
  const book: Book = new Map();
  for (const rep of reps) {
    for (const ch of rep.chapters) {
      for (const node of allNodes(ch.tree)) {
        const k = positionKey(node.fenBefore);
        const list = book.get(k) ?? [];
        list.push({ repId: rep.id, repName: rep.name, chapterName: ch.name, node });
        book.set(k, list);
      }
    }
  }
  return book;
}

/** Moves the study marks as mistakes (?, ??, ?!) in this position. */
export function bookMistakes(book: Book, fen: string): BookEntry[] {
  return (book.get(positionKey(fen)) ?? []).filter((e) => isBadMove(e.node));
}

/** Recommended repertoire moves in this position, one entry per distinct move (preferring entries with an explanation). */
export function bookMoves(book: Book, fen: string): BookEntry[] {
  const list = (book.get(positionKey(fen)) ?? []).filter((e) => !isBadMove(e.node));
  const bySan = new Map<string, BookEntry>();
  for (const e of list) {
    const prev = bySan.get(e.node.san);
    if (!prev || (!prev.node.comment && e.node.comment)) bySan.set(e.node.san, e);
  }
  return [...bySan.values()];
}
