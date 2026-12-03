import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Move } from 'chess.js';
import { api } from '../api.ts';
import Board, { type BoardMove, type MarkerKind } from '../components/Board.tsx';
import { EvalBar, Explanation, moveNumber } from '../components/ui.tsx';
import { Engine, LEVELS, uciToMove, type EngineInfo } from '../lib/engine.ts';
import { buildBook, bookMistakes, bookMoves, type Book, type BookEntry } from '../lib/book.ts';
import { playMoveSound } from '../lib/sound.ts';
import { useAsync } from '../lib/useAsync.ts';
import type { Arrow, Color, GameRecord, RepertoireDetail } from '../../../shared/types.ts';

type Status = 'setup' | 'playing' | 'over';

interface BookNote {
  ply: number;
  san: string;
  kind: 'book' | 'you-left' | 'opp-left' | 'mistake' | 'opp-mistake';
  entry?: BookEntry;
  expected?: string[];
}

const SETTINGS_KEY = 'play-settings';

function loadSettings() {
  try {
    return { color: 'white', level: 3, repId: 0, followBook: true, showEval: false, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') } as {
      color: Color | 'random'; level: number; repId: number; followBook: boolean; showEval: boolean;
    };
  } catch {
    return { color: 'white' as const, level: 3, repId: 0, followBook: true, showEval: false };
  }
}

function resultFor(chess: Chess): { result: string; reason: string } | null {
  if (chess.isCheckmate()) return { result: chess.turn() === 'w' ? '0-1' : '1-0', reason: 'Checkmate' };
  if (chess.isStalemate()) return { result: '1/2-1/2', reason: 'Stalemate' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'Insufficient material' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'Threefold repetition' };
  if (chess.isDraw()) return { result: '1/2-1/2', reason: '50-move rule' };
  return null;
}

export default function Play() {
  const [settings, setSettings] = useState(loadSettings);
  const [userColor, setUserColor] = useState<Color>('white');
  const [status, setStatus] = useState<Status>('setup');
  const chessRef = useRef(new Chess());
  const [fen, setFen] = useState(chessRef.current.fen());
  const [history, setHistory] = useState<Move[]>([]);
  const [marker, setMarker] = useState<{ square: string; kind: MarkerKind } | null>(null);
  const [arrows, setArrows] = useState<Arrow[]>([]);
  const [bookNotes, setBookNotes] = useState<BookNote[]>([]);
  const [thinking, setThinking] = useState(false);
  const [over, setOver] = useState<{ result: string; reason: string } | null>(null);
  const [evalInfo, setEvalInfo] = useState<EngineInfo | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const engine = useRef<Engine | null>(null);
  const analyzer = useRef<Engine | null>(null);
  const gameId = useRef(0);
  const notesEnd = useRef<HTMLDivElement>(null);
  const lastBook = useRef<BookEntry | null>(null);

  const reps = useAsync(async () => {
    const list = await api.repertoires();
    return Promise.all(list.map((r) => api.repertoire(r.id)));
  }, []);
  const games = useAsync(api.games, []);

  useEffect(() => { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }, [settings]);
  useEffect(() => () => { engine.current?.terminate(); analyzer.current?.terminate(); }, []);
  useEffect(() => { notesEnd.current?.scrollIntoView({ block: 'nearest' }); }, [bookNotes, history]);

  const bookReps = (color: Color): RepertoireDetail[] =>
    (reps.data ?? []).filter((r) => r.color === color && (!settings.repId || r.id === settings.repId));
  const book: Book = useMemo(() => buildBook(bookReps(userColor)), [reps.data, settings.repId, userColor]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live evaluation
  useEffect(() => {
    if (!settings.showEval || status === 'setup') {
      analyzer.current?.stop();
      return;
    }
    analyzer.current ??= new Engine();
    void analyzer.current.search(fen, 'go depth 16', { UCI_LimitStrength: false, 'Skill Level': 20 }, setEvalInfo);
  }, [fen, settings.showEval, status]);

  const sync = () => {
    const c = chessRef.current;
    setFen(c.fen());
    setHistory(c.history({ verbose: true }));
  };

  const finish = (res: { result: string; reason: string }, color: Color) => {
    setOver(res);
    setStatus('over');
    const c = chessRef.current;
    c.setHeader('Event', 'Training game');
    c.setHeader('Date', new Date().toISOString().slice(0, 10).replace(/-/g, '.'));
    c.setHeader('White', color === 'white' ? 'You' : `Stockfish (${LEVELS[settings.level].label})`);
    c.setHeader('Black', color === 'black' ? 'You' : `Stockfish (${LEVELS[settings.level].label})`);
    c.setHeader('Result', res.result);
    if (c.history().length < 2) return; // don't store aborted games
    api.saveGame({
      pgn: c.pgn(),
      result: res.result,
      userColor: color,
      engineLevel: settings.level,
      opening: lastBook.current ? `${lastBook.current.repName}: ${lastBook.current.chapterName}` : null,
    }).then(games.reload).catch(() => {});
  };

  /** Applies a move to the game and annotates it with repertoire information. */
  const applyMove = (m: BoardMove, byUser: boolean, color: Color, bookNow: Book): Move | null => {
    const c = chessRef.current;
    const before = c.fen();
    let mv: Move;
    try {
      mv = c.move({ from: m.from, to: m.to, promotion: m.promotion });
    } catch {
      return null;
    }
    playMoveSound(mv.san);
    const candidates = bookMoves(bookNow, before);
    const hit = candidates.find((e) => e.node.san === mv.san);
    const knownMistake = hit ? undefined : bookMistakes(bookNow, before).find((e) => e.node.san === mv.san);
    const ply = c.history().length;
    let mk: MarkerKind | null = null;
    if (hit) {
      setBookNotes((n) => [...n, { ply, san: mv.san, kind: 'book', entry: hit }]);
      lastBook.current = hit;
      mk = 'book';
      setArrows(hit.node.arrows ?? []);
    } else if (knownMistake) {
      setArrows([]);
      setBookNotes((n) => [...n, { ply, san: mv.san, kind: byUser ? 'mistake' : 'opp-mistake', entry: knownMistake, expected: candidates.map((e) => e.node.san) }]);
      mk = byUser ? 'wrong' : null;
    } else {
      setArrows([]);
      if (candidates.length > 0) {
        setBookNotes((n) => [...n, { ply, san: mv.san, kind: byUser ? 'you-left' : 'opp-left', expected: candidates.map((e) => e.node.san) }]);
        if (byUser) mk = 'alt';
      }
    }
    setMarker(mk ? { square: mv.to, kind: mk } : null);
    sync();
    const res = resultFor(c);
    if (res) finish(res, color);
    return mv;
  };

  const engineTurn = async (color: Color, bookNow: Book) => {
    const c = chessRef.current;
    if (resultFor(c)) return;
    const myGame = gameId.current;
    setThinking(true);
    const level = LEVELS[settings.level];
    let move: BoardMove | null = null;
    const candidates = settings.followBook ? bookMoves(bookNow, c.fen()) : [];
    if (candidates.length > 0) {
      await new Promise((r) => setTimeout(r, 450));
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      move = uciToMove(pick.node.uci);
    } else {
      engine.current ??= new Engine();
      const started = Date.now();
      const { move: uci } = await engine.current.search(c.fen(), level.go, level.options);
      const wait = 350 - (Date.now() - started);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (uci) move = uciToMove(uci);
    }
    if (myGame !== gameId.current) return;
    setThinking(false);
    if (move) applyMove(move, false, color, bookNow);
  };

  const start = () => {
    const color: Color = settings.color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : settings.color;
    gameId.current++;
    engine.current?.stop();
    chessRef.current = new Chess();
    setUserColor(color);
    setBookNotes([]);
    lastBook.current = null;
    setMarker(null);
    setArrows([]);
    setOver(null);
    setEvalInfo(null);
    setThinking(false);
    sync();
    setStatus('playing');
    const bookNow = buildBook(bookReps(color));
    if (color === 'black') void engineTurn(color, bookNow);
  };

  const onMove = (m: BoardMove): boolean => {
    if (status !== 'playing' || thinking) return false;
    const mv = applyMove(m, true, userColor, book);
    if (!mv) return false;
    if (!resultFor(chessRef.current)) void engineTurn(userColor, book);
    return true;
  };

  const undo = () => {
    if (thinking || history.length === 0) return;
    const c = chessRef.current;
    const turnIsUser = (c.turn() === 'w') === (userColor === 'white');
    c.undo();
    if (turnIsUser && c.history().length > 0) c.undo();
    const plies = c.history().length;
    setBookNotes((n) => n.filter((x) => x.ply <= plies));
    setMarker(null);
    setArrows([]);
    sync();
    if (status === 'over') { setStatus('playing'); setOver(null); }
  };

  const hint = async () => {
    if (thinking || status !== 'playing') return;
    const candidates = bookMoves(book, chessRef.current.fen());
    if (candidates.length) {
      setArrows(candidates.map((e) => ({ from: e.node.uci.slice(0, 2), to: e.node.uci.slice(2, 4), color: 'rgba(168, 136, 101, 0.9)' })));
      return;
    }
    engine.current ??= new Engine();
    setThinking(true);
    const { move } = await engine.current.search(chessRef.current.fen(), 'go movetime 800', { UCI_LimitStrength: false, 'Skill Level': 20 });
    setThinking(false);
    if (move) setArrows([{ from: move.slice(0, 2), to: move.slice(2, 4), color: 'rgba(0, 110, 220, 0.75)' }]);
  };

  const resign = () => {
    if (status !== 'playing') return;
    gameId.current++;
    engine.current?.stop();
    setThinking(false);
    finish({ result: userColor === 'white' ? '0-1' : '1-0', reason: 'You resigned' }, userColor);
  };

  const last = history[history.length - 1];
  const pairs: { n: number; w?: Move; b?: Move }[] = [];
  history.forEach((m, i) => {
    if (i % 2 === 0) pairs.push({ n: i / 2 + 1, w: m });
    else pairs[pairs.length - 1].b = m;
  });
  const userWon = over && ((over.result === '1-0' && userColor === 'white') || (over.result === '0-1' && userColor === 'black'));
  const inBookNow = status === 'playing' && bookMoves(book, fen).length > 0;

  const copyPgn = async (g: GameRecord) => {
    await navigator.clipboard.writeText(g.pgn);
    setCopied(g.id);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <div className="train-layout">
      <div className="board-col with-eval">
        {settings.showEval && status !== 'setup' && <EvalBar info={evalInfo} orientation={userColor} />}
        <Board
          id="play"
          fen={fen}
          orientation={status === 'setup' && settings.color === 'black' ? 'black' : userColor}
          movable={status === 'playing' && !thinking ? userColor : null}
          onMove={onMove}
          lastMove={last ? { from: last.from, to: last.to } : null}
          arrows={arrows}
          marker={marker}
        />
      </div>
      <aside className="panel">
        <div className="panel-head">
          <h2>Play vs Stockfish</h2>
          {status !== 'setup' && (
            <div className="muted small">
              You play {userColor} · {LEVELS[settings.level].label} ({LEVELS[settings.level].elo}){thinking ? ' · thinking…' : ''}
            </div>
          )}
        </div>

        {status === 'setup' ? (
          <div className="panel-body setup">
            <label>I play</label>
            <div className="segmented">
              {(['white', 'random', 'black'] as const).map((c) => (
                <button key={c} className={settings.color === c ? 'active' : ''} onClick={() => setSettings({ ...settings, color: c })}>
                  {c === 'white' ? '♔ White' : c === 'black' ? '♚ Black' : '🎲 Random'}
                </button>
              ))}
            </div>
            <label>Strength: <b>{LEVELS[settings.level].label}</b> <span className="muted">({LEVELS[settings.level].elo})</span></label>
            <input type="range" min={0} max={LEVELS.length - 1} value={settings.level} onChange={(e) => setSettings({ ...settings, level: Number(e.target.value) })} />
            <label>Opening book</label>
            <select value={settings.repId} onChange={(e) => setSettings({ ...settings, repId: Number(e.target.value) })}>
              <option value={0}>All my repertoires for my colour</option>
              {(reps.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.name} ({r.color})</option>)}
            </select>
            <label className="toggle">
              <input type="checkbox" checked={settings.followBook} onChange={(e) => setSettings({ ...settings, followBook: e.target.checked })} />
              Engine plays my repertoire's lines while in book
            </label>
            <label className="toggle">
              <input type="checkbox" checked={settings.showEval} onChange={(e) => setSettings({ ...settings, showEval: e.target.checked })} />
              Show evaluation bar
            </label>
            <button className="btn btn-primary btn-lg" onClick={start}>Play</button>

            {games.data && games.data.length > 0 && (
              <>
                <h3>Recent games</h3>
                <div className="game-list">
                  {games.data.slice(0, 12).map((g) => {
                    const won = (g.result === '1-0' && g.userColor === 'white') || (g.result === '0-1' && g.userColor === 'black');
                    const draw = g.result === '1/2-1/2';
                    return (
                      <div key={g.id} className="game-row">
                        <span className={`result ${won ? 'win' : draw ? 'draw' : 'loss'}`}>{won ? 'W' : draw ? '½' : 'L'}</span>
                        <div className="grow">
                          <div className="small">{g.opening ?? 'Out of book'} </div>
                          <div className="muted small">{g.userColor} · {LEVELS[g.engineLevel]?.label} · {new Date(g.createdAt).toLocaleDateString()}</div>
                        </div>
                        <button className="btn btn-ghost btn-sm" onClick={() => copyPgn(g)}>{copied === g.id ? 'Copied' : 'PGN'}</button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="panel-body">
              <div className="moves-table">
                {pairs.map((p) => (
                  <div key={p.n} className="moves-row">
                    <span className="muted">{p.n}.</span>
                    <span>{p.w?.san ?? '…'}</span>
                    <span>{p.b?.san ?? ''}</span>
                  </div>
                ))}
              </div>
              {bookNotes.map((n, i) => (
                <div key={i} className={`log-entry ${n.kind === 'book' ? 'opponent' : n.kind === 'you-left' || n.kind === 'mistake' ? 'mistake' : 'intro'}`}>
                  <div className="log-move">
                    <span className="muted">{moveNumber(n.ply)}</span> <b>{n.san}</b>
                    {n.kind === 'book' && <span className="tag tag-book">book</span>}
                  </div>
                  {n.kind === 'book' && <Explanation text={n.entry?.node.comment} />}
                  {n.kind === 'you-left' && <p>You left your repertoire. It plays <b>{n.expected?.join(' or ')}</b> here.</p>}
                  {n.kind === 'opp-mistake' && (
                    <>
                      <p>The opponent played a move your study marks as a mistake. Find the punishment!</p>
                      <Explanation text={n.entry?.node.comment} />
                    </>
                  )}
                  {n.kind === 'mistake' && (
                    <>
                      <p>Your study marks this move as a mistake{n.expected?.length ? <>; it recommends <b>{n.expected.join(' or ')}</b></> : ''}.</p>
                      <Explanation text={n.entry?.node.comment} />
                    </>
                  )}
                  {n.kind === 'opp-left' && <p>The opponent left your repertoire (expected {n.expected?.join(' / ')}). From here on, rely on your principles.</p>}
                </div>
              ))}
              {status === 'playing' && history.length > 0 && !inBookNow && bookNotes.length > 0 && bookNotes[bookNotes.length - 1].kind === 'book' && (
                <div className="notice">End of your prepared lines. Good luck!</div>
              )}
              {over && (
                <div className={`prompt ${userWon ? 'prompt-done' : 'prompt-hint'}`}>
                  <div className="prompt-title">{over.result === '1/2-1/2' ? 'Draw' : userWon ? 'You won! 🎉' : 'You lost'}</div>
                  <p className="muted">{over.reason} · {over.result}</p>
                </div>
              )}
              <div ref={notesEnd} />
            </div>
            <div className="panel-foot row gap wrap">
              {status === 'playing' ? (
                <>
                  <button className="btn btn-secondary btn-sm" onClick={hint} disabled={thinking}>💡 Hint</button>
                  <button className="btn btn-secondary btn-sm" onClick={undo} disabled={thinking}>↶ Undo</button>
                  <button className="btn btn-ghost btn-sm" onClick={resign}>🏳 Resign</button>
                </>
              ) : (
                <>
                  <button className="btn btn-primary" onClick={start}>Rematch</button>
                  <button className="btn btn-secondary" onClick={() => setStatus('setup')}>New game</button>
                </>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
