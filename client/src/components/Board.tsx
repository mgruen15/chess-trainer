import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess, type Square } from 'chess.js';
import type { Arrow, Color, Highlight } from '../../../shared/types.ts';

export type MarkerKind = 'correct' | 'wrong' | 'book' | 'best' | 'hint' | 'alt';

export interface BoardMove {
  from: string;
  to: string;
  promotion?: string;
}

export interface BoardProps {
  fen: string;
  orientation: Color;
  /** Which side may be moved by the user. null = board is read-only. */
  movable?: Color | 'both' | null;
  onMove?: (m: BoardMove) => boolean;
  lastMove?: { from: string; to: string } | null;
  arrows?: Arrow[];
  highlights?: Highlight[];
  marker?: { square: string; kind: MarkerKind } | null;
  id?: string;
}

// Green/cream board, yellow last-move squares, grey move dots.
const LIGHT = '#ebecd0';
const DARK = '#739552';
const LAST_MOVE = 'rgba(255, 255, 51, 0.5)';

const MARKERS: Record<MarkerKind, { bg: string; icon: string }> = {
  correct: { bg: '#81b64c', icon: '✓' },
  best: { bg: '#81b64c', icon: '★' },
  wrong: { bg: '#fa412d', icon: '✕' },
  book: { bg: '#a88865', icon: '📖' },
  hint: { bg: '#5c8bb0', icon: '?' },
  alt: { bg: '#f7c631', icon: '!' },
};

export default function Board({ fen, orientation, movable = null, onMove, lastMove, arrows, highlights, marker, id = 'board' }: BoardProps) {
  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => { setSelected(null); }, [fen]);

  const turn: Color = chess.turn() === 'w' ? 'white' : 'black';
  const canMoveSide = movable === 'both' || movable === turn;

  const targets = useMemo(() => {
    if (!selected) return [];
    return chess.moves({ square: selected as Square, verbose: true });
  }, [chess, selected]);

  const tryMove = (from: string, to: string): boolean => {
    if (!canMoveSide || !onMove) return false;
    const legal = chess.moves({ square: from as Square, verbose: true }).find((m) => m.to === to);
    if (!legal) return false;
    return onMove({ from, to, promotion: legal.promotion ? 'q' : undefined });
  };

  const ownPiece = (square: string) => {
    const p = chess.get(square as Square);
    return !!p && p.color === chess.turn();
  };

  const squareStyles = useMemo(() => {
    const styles: Record<string, CSSProperties> = {};
    const add = (sq: string, s: CSSProperties) => {
      const prev = styles[sq] ?? {};
      const images = [s.backgroundImage, prev.backgroundImage].filter(Boolean).join(', ');
      styles[sq] = { ...prev, ...s, ...(images ? { backgroundImage: images } : {}) };
    };
    if (lastMove) {
      add(lastMove.from, { backgroundColor: LAST_MOVE });
      add(lastMove.to, { backgroundColor: LAST_MOVE });
    }
    for (const h of highlights ?? []) add(h.square, { backgroundColor: h.color });
    if (selected) add(selected, { backgroundColor: LAST_MOVE });
    if (chess.inCheck()) {
      const board = chess.board().flat();
      const king = board.find((p) => p && p.type === 'k' && p.color === chess.turn());
      if (king) add(king.square, { backgroundImage: 'radial-gradient(circle, rgba(255,0,0,0.85) 0%, rgba(231,0,0,0.5) 40%, rgba(169,0,0,0) 72%)' });
    }
    for (const t of targets) {
      const capture = !!chess.get(t.to) || t.flags.includes('e');
      add(t.to, {
        backgroundImage: capture
          ? 'radial-gradient(circle, transparent 0%, transparent 73%, rgba(0,0,0,0.14) 74%, rgba(0,0,0,0.14) 90%, transparent 91%)'
          : 'radial-gradient(circle, rgba(0,0,0,0.14) 0%, rgba(0,0,0,0.14) 16%, transparent 17%)',
        cursor: 'pointer',
      });
    }
    return styles;
  }, [lastMove, highlights, selected, targets, chess]);

  const boardArrows = useMemo(
    () => (arrows ?? []).map((a) => ({ startSquare: a.from, endSquare: a.to, color: a.color })),
    [arrows],
  );

  return (
    <div className="board-wrap">
      <Chessboard
        options={{
          id,
          position: fen,
          boardOrientation: orientation,
          arrows: boardArrows,
          allowDrawingArrows: true,
          clearArrowsOnPositionChange: true,
          animationDurationInMs: 180,
          lightSquareStyle: { backgroundColor: LIGHT },
          darkSquareStyle: { backgroundColor: DARK },
          lightSquareNotationStyle: { color: DARK, fontWeight: 700 },
          darkSquareNotationStyle: { color: LIGHT, fontWeight: 700 },
          alphaNotationStyle: { fontSize: 'clamp(9px, 1.4vw, 13px)' },
          numericNotationStyle: { fontSize: 'clamp(9px, 1.4vw, 13px)' },
          boardStyle: { borderRadius: 4, overflow: 'visible', boxShadow: '0 4px 18px rgba(0,0,0,0.35)' },
          dropSquareStyle: { boxShadow: 'inset 0 0 0 4px rgba(255,255,255,0.65)' },
          canDragPiece: ({ piece }) => canMoveSide && piece.pieceType[0] === (turn === 'white' ? 'w' : 'b'),
          onPieceDrag: ({ square }) => {
            if (square) setSelected(square);
          },
          onPieceDrop: ({ sourceSquare, targetSquare }) => {
            setSelected(null);
            if (!targetSquare || sourceSquare === targetSquare) {
              setSelected(sourceSquare);
              return false;
            }
            return tryMove(sourceSquare, targetSquare);
          },
          onSquareClick: ({ square }) => {
            if (selected && targets.some((t) => t.to === square)) {
              tryMove(selected, square);
              setSelected(null);
            } else if (canMoveSide && ownPiece(square) && selected !== square) {
              setSelected(square);
            } else {
              setSelected(null);
            }
          },
          squareRenderer: ({ square, children }) => (
            <div style={{ width: '100%', height: '100%', position: 'relative', ...squareStyles[square] }}>
              {children}
              {marker?.square === square && (
                <span className="board-marker" style={{ background: MARKERS[marker.kind].bg }}>
                  {MARKERS[marker.kind].icon}
                </span>
              )}
            </div>
          ),
        }}
      />
    </div>
  );
}
