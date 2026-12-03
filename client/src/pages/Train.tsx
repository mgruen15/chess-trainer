import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Chess } from 'chess.js';
import { api } from '../api.ts';
import Board, { type BoardMove, type MarkerKind } from '../components/Board.tsx';
import { ColorChip, Explanation, moveNumber, nagText, ProgressBar } from '../components/ui.tsx';
import { allLines, findNode, isBadMove, moveKey, sideToMove, trainingTree } from '../../../shared/pgn.ts';
import { schedule, type ReviewMode } from '../../../shared/srs.ts';
import type { Arrow, CardState, ChapterTree, MoveNode, RepertoireDetail } from '../../../shared/types.ts';
import { playMoveSound, sound } from '../lib/sound.ts';

interface Line {
  chapterName: string;
  /** Training tree (own mistakes removed). */
  tree: ChapterTree;
  /** Original tree, used to explain known mistakes. */
  full: ChapterTree;
  nodes: MoveNode[];
}

type Phase = 'opponent' | 'user' | 'wrong' | 'line-done' | 'done';

interface LogEntry {
  node: MoveNode;
  kind: 'opponent' | 'correct' | 'mistake' | 'taught';
}

const SESSION_SIZE: Record<ReviewMode, number> = { learn: 5, review: 15, drill: 10 };
const MODE_LABEL: Record<ReviewMode, string> = { learn: 'Learn new moves', review: 'Review', drill: 'Drill' };

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function buildSession(rep: RepertoireDetail, mode: ReviewMode, chapter: number | null): Line[] {
  const now = Date.now();
  const lines: Line[] = rep.chapters
    .filter((ch) => chapter === null || ch.idx === chapter)
    .flatMap((ch) => {
      const tree = trainingTree(ch.tree, rep.color);
      return allLines(tree).map((nodes) => ({ chapterName: ch.name, tree, full: ch.tree, nodes }));
    });
  const keysOf = (l: Line) => l.nodes.filter((n) => sideToMove(n.fenBefore) === rep.color).map(moveKey);
  const withMoves = lines.filter((l) => keysOf(l).length > 0);
  const level = (k: string) => rep.cards[k]?.level ?? 0;

  if (mode === 'learn') {
    return withMoves.filter((l) => keysOf(l).some((k) => level(k) === 0)).slice(0, SESSION_SIZE.learn);
  }
  if (mode === 'review') {
    const due = (k: string) => level(k) > 0 && rep.cards[k].dueAt <= now;
    const firstDue = (l: Line) => Math.min(...keysOf(l).filter(due).map((k) => rep.cards[k].dueAt));
    const dueLines = withMoves.filter((l) => keysOf(l).some(due)).sort((a, b) => firstDue(a) - firstDue(b));
    // Cover every due move with as few lines as possible.
    const covered = new Set<string>();
    const picked: Line[] = [];
    for (const l of dueLines) {
      const fresh = keysOf(l).filter((k) => due(k) && !covered.has(k));
      if (fresh.length === 0) continue;
      fresh.forEach((k) => covered.add(k));
      picked.push(l);
      if (picked.length >= SESSION_SIZE.review) break;
    }
    return shuffle(picked);
  }
  return shuffle(withMoves).slice(0, SESSION_SIZE.drill);
}

export default function Train() {
  const id = Number(useParams().id);
  const [params] = useSearchParams();
  const mode = (['learn', 'review', 'drill'].includes(params.get('mode') ?? '') ? params.get('mode') : 'review') as ReviewMode;
  const chapterParam = params.get('chapter');
  const chapter = chapterParam !== null ? Number(chapterParam) : null;

  const [rep, setRep] = useState<RepertoireDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const [lines, setLines] = useState<Line[]>([]);
  const [lineIdx, setLineIdx] = useState(0);
  const [pos, setPos] = useState(0);
  const [phase, setPhase] = useState<Phase>('opponent');
  const [fen, setFen] = useState(new Chess().fen());
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const [marker, setMarker] = useState<{ square: string; kind: MarkerKind } | null>(null);
  const [arrows, setArrows] = useState<Arrow[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [attempts, setAttempts] = useState(0);
  const [hintShown, setHintShown] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const results = useRef(new Map<string, boolean>());
  const [tally, setTally] = useState({ correct: 0, mistakes: 0, learned: 0, lines: 0 });
  const logEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.repertoire(id).then((r) => {
      setRep(r);
      setCards(r.cards);
      const session = buildSession(r, mode, chapter);
      setLines(session);
      setPhase(session.length ? 'opponent' : 'done');
    }).catch((e: Error) => setError(e.message));
  }, [id, mode, chapter]);

  const line = lines[lineIdx];
  const node = line?.nodes[pos];
  const userTurn = !!node && !!rep && sideToMove(node.fenBefore) === rep.color;
  const key = node ? moveKey(node) : '';
  const isNew = userTurn && (cards[key]?.level ?? 0) === 0 && !results.current.has(key);

  // Reset board at the start of each line.
  useEffect(() => {
    if (!line) return;
    setFen(line.tree.startFen);
    setLastMove(null);
    setMarker(null);
    setArrows(line.tree.arrows ?? []);
    setLog([]);
    setPos(0);
    results.current = new Map();
    setPhase('opponent');
  }, [line]);

  // Drive the line: auto-play opponent moves, detect the end.
  useEffect(() => {
    if (!line || !rep || phase !== 'opponent') return;
    if (pos >= line.nodes.length) {
      finishLine();
      return;
    }
    if (!userTurn) {
      const t = setTimeout(() => {
        const n = line.nodes[pos];
        setFen(n.fen);
        setLastMove({ from: n.uci.slice(0, 2), to: n.uci.slice(2, 4) });
        setMarker(null);
        setArrows(n.arrows ?? []);
        setLog((l) => [...l, { node: n, kind: 'opponent' }]);
        playMoveSound(n.san);
        setPos((p) => p + 1);
      }, pos === 0 ? 350 : 550);
      return () => clearTimeout(t);
    }
    setPhase('user');
    setAttempts(0);
    setHintShown(false);
    setNotice(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, pos, phase, userTurn, rep]);

  // New moves are shown with an arrow (teaching), known moves must be found.
  useEffect(() => {
    if (phase === 'user' && node && (isNew || hintShown)) {
      setArrows([{ from: node.uci.slice(0, 2), to: node.uci.slice(2, 4), color: 'rgba(129, 182, 76, 0.9)' }]);
    }
  }, [phase, node, isNew, hintShown]);

  useEffect(() => {
    logEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [log, phase]);

  const finishLine = useCallback(() => {
    if (!rep) return;
    setPhase('line-done');
    setTally((t) => ({ ...t, lines: t.lines + 1 }));
    const res = [...results.current.entries()].map(([k, correct]) => ({ key: k, correct }));
    if (res.length === 0) return;
    // Optimistic local update so later lines in this session know what was learned.
    setCards((prev) => {
      const next = { ...prev };
      for (const r of res) next[r.key] = schedule(prev[r.key], r.key, r.correct, mode);
      return next;
    });
    api.review(rep.id, mode, res)
      .then((updated) => setCards((prev) => ({ ...prev, ...updated })))
      .catch((e: Error) => setNotice(`Could not save progress: ${e.message}`));
  }, [rep, mode]);

  const onMove = (m: BoardMove): boolean => {
    if (phase !== 'user' || !node || !line) return false;
    const chess = new Chess(fen);
    let played;
    try {
      played = chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    } catch {
      return false;
    }
    if (played.san === node.san) {
      const firstTry = !results.current.has(key);
      if (firstTry) results.current.set(key, !hintShown);
      const taught = isNew;
      setTally((t) => ({
        ...t,
        correct: t.correct + (firstTry && !hintShown && !taught ? 1 : 0),
        learned: t.learned + (taught ? 1 : 0),
      }));
      setFen(node.fen);
      setLastMove({ from: m.from, to: m.to });
      setMarker({ square: m.to, kind: taught ? 'book' : 'correct' });
      setArrows(node.arrows ?? []);
      setLog((l) => [...l, { node, kind: taught ? 'taught' : results.current.get(key) ? 'correct' : 'mistake' }]);
      if (taught) playMoveSound(node.san); else sound.correct();
      setPhase('opponent');
      setPos((p) => p + 1);
      return true;
    }

    // Another move from the repertoire at this position?
    const siblings = pos === 0 ? line.tree.children : line.nodes[pos - 1].children;
    if (siblings.some((s) => s.san === played.san)) {
      setNotice(`${played.san} is also in your repertoire, but this line continues with a different move. Try again.`);
      setMarker({ square: m.to, kind: 'alt' });
      return false;
    }

    if (isNew) {
      setNotice(`Follow the green arrow: play ${node.san}.`);
      return false;
    }

    // A mistake the study explicitly warns about?
    const fullParent = pos === 0 ? line.full : findNode(line.full, line.nodes[pos - 1].id);
    const known = fullParent?.children.find((c) => c.san === played.san && isBadMove(c));

    // Wrong move: show it briefly, then take it back.
    sound.wrong();
    if (!results.current.has(key)) {
      results.current.set(key, false);
      setTally((t) => ({ ...t, mistakes: t.mistakes + 1 }));
    }
    const tries = attempts + 1;
    setAttempts(tries);
    setFen(chess.fen());
    setLastMove({ from: m.from, to: m.to });
    setMarker({ square: m.to, kind: 'wrong' });
    setPhase('wrong');
    const why = known?.comment ? ` The study says: ${known.comment}` : known ? ' The study marks it as a mistake.' : '';
    setNotice((tries >= 2 ? `The repertoire move is ${node.san}.` : `${played.san} is not the repertoire move. Try again.`) + why);
    setTimeout(() => {
      setFen(node.fenBefore);
      setLastMove(null);
      setMarker(null);
      if (tries >= 2) setHintShown(true);
      setPhase('user');
    }, 700);
    return true;
  };

  const showHint = () => {
    if (!node) return;
    if (!results.current.has(key)) {
      results.current.set(key, false);
      setTally((t) => ({ ...t, mistakes: t.mistakes + 1 }));
    }
    setHintShown(true);
  };

  const nextLine = useCallback(() => {
    if (lineIdx + 1 >= lines.length) setPhase('done');
    else setLineIdx((i) => i + 1);
  }, [lineIdx, lines.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && phase === 'line-done') nextLine();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, nextLine]);

  const prompt = useMemo(() => {
    if (!node || phase === 'line-done' || phase === 'done') return null;
    if (phase === 'opponent') return null;
    if (isNew) return { title: `New move: ${moveNumber(node.ply)} ${node.san}`, body: node.comment, kind: 'teach' };
    if (hintShown) return { title: `Play ${node.san}`, body: node.comment, kind: 'hint' };
    return { title: 'Your move', body: 'Play the move from your repertoire.', kind: 'quiz' };
  }, [node, phase, isNew, hintShown]);

  if (error) return <div className="page"><div className="error">{error}</div></div>;
  if (!rep) return <div className="page muted">Loading…</div>;

  if (phase === 'done') {
    const total = tally.correct + tally.mistakes;
    return (
      <div className="page narrow">
        <div className="card session-done">
          <div className="big-icon">{lines.length === 0 ? '✓' : '🏆'}</div>
          {lines.length === 0 ? (
            <>
              <h1>Nothing to do here</h1>
              <p className="muted">
                {mode === 'review' ? 'No moves are due right now. Come back later or drill the repertoire.' : 'You have learned every move in this selection.'}
              </p>
            </>
          ) : (
            <>
              <h1>Session complete</h1>
              <div className="stat-row">
                <div className="stat"><div className="stat-value">{tally.lines}</div><div className="stat-label">Lines</div></div>
                <div className="stat"><div className="stat-value">{tally.learned}</div><div className="stat-label">New moves</div></div>
                <div className="stat"><div className="stat-value">{total ? `${Math.round((tally.correct / total) * 100)}%` : '–'}</div><div className="stat-label">Accuracy</div></div>
              </div>
            </>
          )}
          <div className="row gap center">
            <Link className="btn btn-secondary" to={`/rep/${rep.id}`}>Back to repertoire</Link>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>Another session</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="train-layout">
      <div className="board-col">
        <Board
          id="train"
          fen={fen}
          orientation={rep.color}
          movable={phase === 'user' ? rep.color : null}
          onMove={onMove}
          lastMove={lastMove}
          arrows={arrows}
          highlights={pos > 0 ? line?.nodes[pos - 1]?.highlights : line?.tree.highlights}
          marker={marker}
        />
      </div>
      <aside className="panel">
        <div className="panel-head">
          <Link to={`/rep/${rep.id}`} className="back">← {rep.name}</Link>
          <div className="row between">
            <h2>{MODE_LABEL[mode]}</h2>
            <ColorChip color={rep.color} />
          </div>
          <div className="muted small">{line?.chapterName} · Line {Math.min(lineIdx + 1, lines.length)} of {lines.length}</div>
          <ProgressBar value={lineIdx + (phase === 'line-done' ? 1 : 0)} max={lines.length} />
        </div>

        <div className="panel-body">
          {line?.tree.comment && (
            <div className="log-entry intro"><Explanation text={line.tree.comment} /></div>
          )}
          {log.map((e, i) => (
            <div key={i} className={`log-entry ${e.kind}`}>
              <div className="log-move">
                <span className="muted">{moveNumber(e.node.ply)}</span> <b>{e.node.san}{nagText(e.node.nags)}</b>
                {e.kind === 'correct' && <span className="tag tag-good">✓</span>}
                {e.kind === 'mistake' && <span className="tag tag-bad">missed</span>}
                {e.kind === 'taught' && <span className="tag tag-new">new</span>}
              </div>
              <Explanation text={e.node.comment} />
            </div>
          ))}
          {prompt && (
            <div className={`prompt prompt-${prompt.kind}`}>
              <div className="prompt-title">{prompt.title}</div>
              {prompt.kind === 'quiz' ? <p className="muted">{prompt.body}</p> : <Explanation text={prompt.body} />}
            </div>
          )}
          {notice && phase !== 'line-done' && <div className="notice">{notice}</div>}
          {phase === 'line-done' && (
            <div className="prompt prompt-done">
              <div className="prompt-title">Line complete ✓</div>
              <p className="muted">{lineIdx + 1 < lines.length ? 'Press Enter or click below for the next line.' : 'That was the last line of this session.'}</p>
            </div>
          )}
          <div ref={logEnd} />
        </div>

        <div className="panel-foot row gap">
          {phase === 'user' && !isNew && !hintShown && <button className="btn btn-secondary" onClick={showHint}>💡 Hint</button>}
          {phase === 'line-done' && (
            <button className="btn btn-primary grow" onClick={nextLine}>{lineIdx + 1 < lines.length ? 'Next line →' : 'Finish session'}</button>
          )}
          <div className="grow" />
          <span className="muted small">✓ {tally.correct} · ✕ {tally.mistakes} · new {tally.learned}</span>
        </div>
      </aside>
    </div>
  );
}
