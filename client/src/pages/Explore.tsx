import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Chess } from 'chess.js';
import { api } from '../api.ts';
import Board, { type BoardMove } from '../components/Board.tsx';
import { ColorChip, EvalBar, Explanation, moveNumber, nagText } from '../components/ui.tsx';
import { isBadMove, moveKey, sideToMove } from '../../../shared/pgn.ts';
import { formatDue } from '../../../shared/srs.ts';
import type { Arrow, MoveNode } from '../../../shared/types.ts';
import { useAsync } from '../lib/useAsync.ts';
import { Engine, formatEval, type EngineInfo } from '../lib/engine.ts';
import { playMoveSound } from '../lib/sound.ts';

function pvToSan(fen: string, pv: string[], max = 8): string {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const uci of pv.slice(0, max)) {
    try {
      const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      const ply = (chess.moveNumber() - 1) * 2 + (chess.turn() === 'w' ? 0 : 1);
      out.push(m.color === 'w' || out.length === 0 ? `${moveNumber(ply)} ${m.san}` : m.san);
    } catch {
      break;
    }
  }
  return out.join(' ');
}

export default function Explore() {
  const id = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const chapterIdx = Number(params.get('chapter') ?? 0);
  const { data: rep, error } = useAsync(() => api.repertoire(id), [id]);
  const notes = useAsync(api.notes, []);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [engineOn, setEngineOn] = useState(false);
  const [info, setInfo] = useState<EngineInfo | null>(null);
  const engine = useRef<Engine | null>(null);
  const activeRef = useRef<HTMLSpanElement | null>(null);

  const chapter = rep?.chapters.find((c) => c.idx === chapterIdx) ?? rep?.chapters[0];

  const index = useMemo(() => {
    const byId = new Map<string, MoveNode>();
    const parent = new Map<string, MoveNode | null>();
    const walk = (n: MoveNode, p: MoveNode | null) => {
      byId.set(n.id, n);
      parent.set(n.id, p);
      n.children.forEach((c) => walk(c, n));
    };
    chapter?.tree.children.forEach((c) => walk(c, null));
    return { byId, parent };
  }, [chapter]);

  useEffect(() => { setCurrentId(null); }, [chapter]);

  const current = currentId ? index.byId.get(currentId) ?? null : null;
  const fen = current?.fen ?? chapter?.tree.startFen ?? new Chess().fen();
  const children = current ? current.children : chapter?.tree.children ?? [];
  const key = current ? moveKey(current) : null;

  useEffect(() => {
    setNoteDraft(key ? notes.data?.[key] ?? '' : '');
    setNotice(null);
  }, [key, notes.data]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [currentId]);

  // Engine analysis
  useEffect(() => {
    if (!engineOn) {
      engine.current?.stop();
      setInfo(null);
      return;
    }
    engine.current ??= new Engine();
    setInfo(null);
    void engine.current.search(fen, 'go depth 20', { UCI_LimitStrength: false, 'Skill Level': 20 }, setInfo);
  }, [engineOn, fen]);
  useEffect(() => () => { engine.current?.terminate(); }, []);

  const go = (n: MoveNode | null) => {
    if (n) playMoveSound(n.san);
    setCurrentId(n?.id ?? null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); setCurrentId(current ? index.parent.get(current.id)?.id ?? null : null); }
      if (e.key === 'ArrowRight' && children[0]) { e.preventDefault(); go(children[0]); }
      if (e.key === 'Home') setCurrentId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error) return <div className="page"><div className="error">{error}</div></div>;
  if (!rep || !chapter) return <div className="page muted">Loading…</div>;

  const onMove = (m: BoardMove) => {
    const chess = new Chess(fen);
    try {
      const played = chess.move(m);
      const child = children.find((c) => c.san === played.san);
      if (child) {
        go(child);
        return true;
      }
      setNotice(`${played.san} is not in this chapter.`);
    } catch {
      /* illegal */
    }
    return false;
  };

  const saveNote = async () => {
    if (!key) return;
    if ((notes.data?.[key] ?? '') === noteDraft) return;
    await api.saveNote(key, noteDraft);
    notes.setData({ ...(notes.data ?? {}), [key]: noteDraft });
  };

  const renderSeq = (nodes: MoveNode[], forceNumber: boolean): ReactNode[] => {
    if (nodes.length === 0) return [];
    const [main, ...alts] = nodes;
    const out: ReactNode[] = [];
    const white = sideToMove(main.fenBefore) === 'white';
    const hasNote = !!notes.data?.[moveKey(main)];
    out.push(
      <span
        key={main.id}
        ref={main.id === currentId ? activeRef : undefined}
        className={`tree-move${main.id === currentId ? ' active' : ''}${isBadMove(main) ? ' bad' : ''}`}
        onClick={() => go(main)}
      >
        {(white || forceNumber) && <span className="tree-num">{moveNumber(main.ply)}</span>}
        {main.san}{nagText(main.nags)}{hasNote && <span className="note-dot" title="Has a personal note">•</span>}
      </span>,
    );
    if (main.comment) out.push(<span key={main.id + 'c'} className="tree-comment">{main.comment}</span>);
    for (const alt of alts) {
      out.push(<span key={alt.id + 'v'} className="tree-variation">{renderSeq([alt], true)}</span>);
    }
    out.push(...renderSeq(main.children, alts.length > 0 || !!main.comment));
    return out;
  };

  const best = info?.pv[0];
  const engineArrow: Arrow[] = engineOn && best ? [{ from: best.slice(0, 2), to: best.slice(2, 4), color: 'rgba(0, 110, 220, 0.75)' }] : [];
  const arrows = [...(current?.arrows ?? (current ? [] : chapter.tree.arrows ?? [])), ...engineArrow];
  const card = key ? rep.cards[key] : undefined;
  const isUserMove = current ? sideToMove(current.fenBefore) === rep.color : false;

  return (
    <div className="train-layout">
      <div className="board-col with-eval">
        {engineOn && <EvalBar info={info} orientation={rep.color} />}
        <Board
          id="explore"
          fen={fen}
          orientation={rep.color}
          movable="both"
          onMove={onMove}
          lastMove={current ? { from: current.uci.slice(0, 2), to: current.uci.slice(2, 4) } : null}
          arrows={arrows}
          highlights={current?.highlights ?? (current ? [] : chapter.tree.highlights)}
        />
      </div>
      <aside className="panel">
        <div className="panel-head">
          <Link to={`/rep/${rep.id}`} className="back">← {rep.name}</Link>
          <div className="row between gap">
            <select value={chapter.idx} onChange={(e) => setParams({ chapter: e.target.value })}>
              {rep.chapters.map((c) => <option key={c.id} value={c.idx}>{c.idx + 1}. {c.name}</option>)}
            </select>
            <ColorChip color={rep.color} />
          </div>
        </div>
        <div className="panel-body tree">
          {chapter.tree.comment && <span className="tree-comment intro">{chapter.tree.comment}</span>}
          {renderSeq(chapter.tree.children, true)}
        </div>
        <div className="panel-detail">
          {current ? (
            <>
              <div className="row between">
                <b>{moveNumber(current.ply)} {current.san}{nagText(current.nags)}</b>
                {isUserMove && (
                  <span className="muted small">
                    {isBadMove(current)
                      ? 'Marked as a mistake: not trained'
                      : card && card.level > 0 ? `Level ${card.level} · review ${formatDue(card.dueAt)}` : 'Not learned yet'}
                  </span>
                )}
              </div>
              <Explanation text={current.comment} />
              <textarea
                placeholder="Your own note on this move…"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onBlur={saveNote}
                rows={2}
              />
            </>
          ) : (
            <span className="muted small">Start position. Use ← → or click moves. You can also play moves on the board.</span>
          )}
          {notice && <div className="notice">{notice}</div>}
          {engineOn && (
            <div className="engine-line small">
              <b>{formatEval(info)}</b> <span className="muted">depth {info?.depth ?? 0}</span>
              <div>{info ? pvToSan(fen, info.pv) : 'Thinking…'}</div>
            </div>
          )}
        </div>
        <div className="panel-foot row gap">
          <button className="btn btn-secondary btn-sm" onClick={() => setCurrentId(null)}>⏮</button>
          <button className="btn btn-secondary btn-sm" onClick={() => setCurrentId(current ? index.parent.get(current.id)?.id ?? null : null)}>◀</button>
          <button className="btn btn-secondary btn-sm" onClick={() => children[0] && go(children[0])}>▶</button>
          <div className="grow" />
          <label className="toggle small">
            <input type="checkbox" checked={engineOn} onChange={(e) => setEngineOn(e.target.checked)} /> Engine
          </label>
        </div>
      </aside>
    </div>
  );
}
