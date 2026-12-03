import { Chess, DEFAULT_POSITION } from 'chess.js';
import type { Arrow, ChapterTree, Highlight, MoveNode } from './types.ts';

export interface ParsedGame {
  headers: Record<string, string>;
  tree: ChapterTree;
  warnings: string[];
}

type Token =
  | { t: 'header'; key: string; value: string }
  | { t: 'comment'; text: string }
  | { t: 'open' }
  | { t: 'close' }
  | { t: 'nag'; n: number }
  | { t: 'result'; value: string }
  | { t: 'move'; san: string; nags: number[] };

const SUFFIX_NAGS: Record<string, number> = { '!': 1, '?': 2, '!!': 3, '??': 4, '!?': 5, '?!': 6 };
const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

function tokenize(pgn: string): Token[] {
  const tokens: Token[] = [];
  const s = pgn.replace(/\r\n?/g, '\n');
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '%' && (i === 0 || s[i - 1] === '\n')) {
      // escape line
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (c === '[') {
      const end = s.indexOf(']', i);
      const m = /^\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]$/.exec(s.slice(i, end + 1));
      if (m) tokens.push({ t: 'header', key: m[1], value: m[2].replace(/\\(.)/g, '$1') });
      i = end < 0 ? s.length : end + 1;
      continue;
    }
    if (c === '{') {
      const end = s.indexOf('}', i);
      tokens.push({ t: 'comment', text: s.slice(i + 1, end < 0 ? s.length : end) });
      i = end < 0 ? s.length : end + 1;
      continue;
    }
    if (c === ';') {
      const end = s.indexOf('\n', i);
      tokens.push({ t: 'comment', text: s.slice(i + 1, end < 0 ? s.length : end) });
      i = end < 0 ? s.length : end;
      continue;
    }
    if (c === '(') { tokens.push({ t: 'open' }); i++; continue; }
    if (c === ')') { tokens.push({ t: 'close' }); i++; continue; }
    if (c === '$') {
      const m = /^\$(\d+)/.exec(s.slice(i));
      if (m) { tokens.push({ t: 'nag', n: Number(m[1]) }); i += m[0].length; continue; }
      i++;
      continue;
    }
    const m = /^[^\s{}()[\];$]+/.exec(s.slice(i));
    if (!m) { i++; continue; }
    i += m[0].length;
    let word = m[0];
    if (RESULTS.has(word)) { tokens.push({ t: 'result', value: word }); continue; }
    word = word.replace(/^\d+\.*/, ''); // strip move numbers like "12." or "12..." or "1.e4"
    if (!word) continue;
    const nags: number[] = [];
    const suffix = /([!?]{1,2})$/.exec(word);
    if (suffix) {
      word = word.slice(0, -suffix[1].length);
      if (SUFFIX_NAGS[suffix[1]]) nags.push(SUFFIX_NAGS[suffix[1]]);
    }
    word = word.replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O');
    if (word) tokens.push({ t: 'move', san: word, nags });
  }
  return tokens;
}

const ARROW_COLORS: Record<string, string> = {
  G: 'rgba(21, 120, 27, 0.8)',
  R: 'rgba(200, 40, 40, 0.8)',
  Y: 'rgba(230, 160, 0, 0.85)',
  B: 'rgba(0, 48, 136, 0.8)',
};
const SQUARE_COLORS: Record<string, string> = {
  G: 'rgba(21, 120, 27, 0.45)',
  R: 'rgba(200, 40, 40, 0.45)',
  Y: 'rgba(230, 200, 0, 0.5)',
  B: 'rgba(0, 80, 200, 0.4)',
};

/** Pulls Lichess-style [%cal ...] / [%csl ...] annotations out of a comment. */
export function parseComment(raw: string): { text: string; arrows: Arrow[]; highlights: Highlight[] } {
  const arrows: Arrow[] = [];
  const highlights: Highlight[] = [];
  const text = raw
    .replace(/\[%cal\s+([^\]]*)\]/g, (_, list: string) => {
      for (const a of list.split(',')) {
        const m = /^([GRYB])([a-h][1-8])([a-h][1-8])$/.exec(a.trim());
        if (m) arrows.push({ from: m[2], to: m[3], color: ARROW_COLORS[m[1]] });
      }
      return '';
    })
    .replace(/\[%csl\s+([^\]]*)\]/g, (_, list: string) => {
      for (const a of list.split(',')) {
        const m = /^([GRYB])([a-h][1-8])$/.exec(a.trim());
        if (m) highlights.push({ square: m[2], color: SQUARE_COLORS[m[1]] });
      }
      return '';
    })
    .replace(/\[%[^\]]*\]/g, '') // clocks, evals and other commands
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
  return { text, arrows, highlights };
}

interface ParseNode {
  fen: string;
  ply: number;
  children: MoveNode[];
  comment?: string;
  arrows?: Arrow[];
  highlights?: Highlight[];
  nags?: number[];
  parent: ParseNode | null;
}

function addComment(target: { comment?: string; arrows?: Arrow[]; highlights?: Highlight[] }, raw: string) {
  const { text, arrows, highlights } = parseComment(raw);
  if (text) target.comment = target.comment ? `${target.comment}\n\n${text}` : text;
  if (arrows.length) target.arrows = [...(target.arrows ?? []), ...arrows];
  if (highlights.length) target.highlights = [...(target.highlights ?? []), ...highlights];
}

function parseOne(headers: Record<string, string>, tokens: Token[], idPrefix: string): ParsedGame {
  const warnings: string[] = [];
  const startFen = headers.FEN || DEFAULT_POSITION;
  const startPly = (() => {
    const parts = startFen.split(' ');
    return (Number(parts[5] || 1) - 1) * 2 + (parts[1] === 'b' ? 1 : 0);
  })();
  const root: ParseNode = { fen: startFen, ply: startPly, children: [], parent: null };
  let counter = 0;
  let cur: ParseNode = root;
  let last: ParseNode | null = null; // last node created at this level
  let pending: string[] = []; // comments seen before the first move of a variation
  const stack: { cur: ParseNode; last: ParseNode | null }[] = [];
  let skipDepth = 0; // > 0 while skipping a broken variation
  let stopped = false;

  for (const tok of tokens) {
    if (stopped) break;
    if (skipDepth > 0) {
      if (tok.t === 'open') skipDepth++;
      else if (tok.t === 'close') {
        skipDepth--;
        if (skipDepth === 0) {
          const st = stack.pop()!;
          cur = st.cur;
          last = st.last;
        }
      }
      continue;
    }
    switch (tok.t) {
      case 'comment': {
        if (last) addComment(last, tok.text);
        else if (cur === root && stack.length === 0) addComment(root, tok.text);
        else pending.push(tok.text);
        break;
      }
      case 'nag':
        if (last) last.nags = [...(last.nags ?? []), tok.n];
        break;
      case 'open': {
        if (!last || !last.parent) {
          warnings.push('Variation without a preceding move was skipped.');
          stack.push({ cur, last });
          skipDepth = 1;
          break;
        }
        stack.push({ cur, last });
        cur = last.parent;
        last = null;
        pending = [];
        break;
      }
      case 'close': {
        const st = stack.pop();
        if (st) { cur = st.cur; last = st.last; }
        break;
      }
      case 'move': {
        const chess = new Chess(cur.fen);
        let mv;
        try {
          mv = chess.move(tok.san, { strict: false });
        } catch {
          mv = null;
        }
        if (!mv) {
          warnings.push(`Illegal move "${tok.san}" after ${cur.fen}`);
          if (stack.length > 0) skipDepth = 1;
          else stopped = true;
          break;
        }
        const existing = cur.children.find((c) => c.san === mv.san) as (MoveNode & ParseNode) | undefined;
        let node: MoveNode & ParseNode;
        if (existing) {
          node = existing;
        } else {
          node = {
            id: `${idPrefix}${counter++}`,
            san: mv.san,
            uci: mv.from + mv.to + (mv.promotion ?? ''),
            fenBefore: cur.fen,
            fen: chess.fen(),
            ply: cur.ply + 1,
            children: [],
            parent: cur,
          };
          cur.children.push(node);
        }
        if (tok.nags.length) node.nags = [...(node.nags ?? []), ...tok.nags];
        for (const p of pending) addComment(node, p);
        pending = [];
        last = node;
        cur = node;
        break;
      }
      default:
        break;
    }
  }

  const strip = (n: MoveNode & Partial<ParseNode>): MoveNode => {
    const out: MoveNode = {
      id: n.id,
      san: n.san,
      uci: n.uci,
      fenBefore: n.fenBefore,
      fen: n.fen,
      ply: n.ply,
      children: n.children.map((c) => strip(c as MoveNode & ParseNode)),
    };
    if (n.comment) out.comment = n.comment;
    if (n.nags?.length) out.nags = n.nags;
    if (n.arrows?.length) out.arrows = n.arrows;
    if (n.highlights?.length) out.highlights = n.highlights;
    return out;
  };

  return {
    headers,
    warnings,
    tree: {
      startFen,
      comment: root.comment,
      arrows: root.arrows,
      highlights: root.highlights,
      children: root.children.map((c) => strip(c as MoveNode & ParseNode)),
    },
  };
}

/** Parses a (multi-game) PGN text, including variations, comments and Lichess arrows. */
export function parsePgn(pgn: string): ParsedGame[] {
  const tokens = tokenize(pgn);
  const games: ParsedGame[] = [];
  let headers: Record<string, string> = {};
  let body: Token[] = [];
  let inBody = false;
  const flush = () => {
    if (body.some((t) => t.t === 'move') || Object.keys(headers).length) {
      games.push(parseOne(headers, body, `g${games.length}n`));
    }
    headers = {};
    body = [];
    inBody = false;
  };
  for (const tok of tokens) {
    if (tok.t === 'header') {
      if (inBody) flush();
      headers[tok.key] = tok.value;
    } else if (tok.t === 'result') {
      // results only terminate a game at the top level
      const depth = body.reduce((d, t) => d + (t.t === 'open' ? 1 : t.t === 'close' ? -1 : 0), 0);
      if (depth === 0) flush();
    } else {
      inBody = true;
      body.push(tok);
    }
  }
  flush();
  return games.filter((g) => g.tree.children.length > 0);
}

/** Position key: FEN without the move counters. */
export function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

/** Identifies "this move from this position" across chapters and repertoires. */
export function moveKey(node: Pick<MoveNode, 'fenBefore' | 'san'>): string {
  return `${positionKey(node.fenBefore)}|${node.san}`;
}

export function sideToMove(fen: string): 'white' | 'black' {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

/** All root-to-leaf paths of a tree. */
export function allLines(tree: ChapterTree): MoveNode[][] {
  const lines: MoveNode[][] = [];
  const walk = (node: MoveNode, path: MoveNode[]) => {
    const p = [...path, node];
    if (node.children.length === 0) lines.push(p);
    else node.children.forEach((c) => walk(c, p));
  };
  tree.children.forEach((c) => walk(c, []));
  return lines;
}

/** Every node of a tree, depth first. */
export function allNodes(tree: ChapterTree): MoveNode[] {
  const out: MoveNode[] = [];
  const walk = (n: MoveNode) => {
    out.push(n);
    n.children.forEach(walk);
  };
  tree.children.forEach(walk);
  return out;
}

/** The moves the trainee has to find (moves played by the repertoire's colour). */
export function userMoves(tree: ChapterTree, color: 'white' | 'black'): MoveNode[] {
  return allNodes(tree).filter((n) => sideToMove(n.fenBefore) === color);
}

const BAD_NAGS = new Set([2, 4, 6]); // ?, ??, ?!

/** A move annotated as a mistake or dubious. */
export function isBadMove(n: Pick<MoveNode, 'nags'>): boolean {
  return !!n.nags?.some((x) => BAD_NAGS.has(x));
}

/**
 * The tree as it is trained: own moves marked ?, ?? or ?! are cut off together with
 * everything after them. Studies use such variations to show what NOT to play; they are
 * still shown in Explore, but never asked as repertoire moves.
 */
export function trainingTree(tree: ChapterTree, color: 'white' | 'black'): ChapterTree {
  const prune = (nodes: MoveNode[]): MoveNode[] =>
    nodes
      .filter((n) => !(sideToMove(n.fenBefore) === color && isBadMove(n)))
      .map((n) => ({ ...n, children: prune(n.children) }));
  return { ...tree, children: prune(tree.children) };
}

/** Finds a node by id. */
export function findNode(tree: ChapterTree, id: string): MoveNode | null {
  const stack = [...tree.children];
  while (stack.length) {
    const n = stack.pop()!;
    if (n.id === id) return n;
    stack.push(...n.children);
  }
  return null;
}

export interface ChapterStats {
  moves: number;
  lines: number;
  maxPlies: number;
  commentPct: number;
  customStart: boolean;
}

export function chapterStats(tree: ChapterTree): ChapterStats {
  const nodes = allNodes(tree);
  const lines = allLines(tree);
  return {
    moves: nodes.length,
    lines: lines.length,
    maxPlies: Math.max(0, ...lines.map((l) => l.length)),
    commentPct: nodes.length ? Math.round((nodes.filter((n) => n.comment).length / nodes.length) * 100) : 0,
    customStart: tree.startFen.split(' ')[0] !== 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR',
  };
}

/** Guess whether a study chapter is repertoire material (not a model game, quiz copy or outdated chapter). */
export function looksLikeRepertoire(name: string, s: ChapterStats): boolean {
  if (/memory check|deprecated|depricated|model game|\bvs\.?\s|example|puzzle|quiz/i.test(name)) return false;
  if (s.lines === 1 && s.maxPlies > 50) return false; // a single long game
  if (s.maxPlies > 60 && s.commentPct < 10) return false;
  return true;
}

export const NAG_SYMBOLS: Record<number, string> = {
  1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!', 10: '=', 13: '∞', 14: '⩲', 15: '⩱', 16: '±', 17: '∓', 18: '+-', 19: '-+',
};
