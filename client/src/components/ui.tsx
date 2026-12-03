import type { Color } from '../../../shared/types.ts';
import { NAG_SYMBOLS } from '../../../shared/pgn.ts';
import { formatEval, whiteShare, type EngineInfo } from '../lib/engine.ts';

export function ColorChip({ color }: { color: Color }) {
  return <span className={`color-chip ${color}`} title={`You play ${color}`}>{color === 'white' ? '♔' : '♚'}</span>;
}

export function ProgressBar({ value, max, due = 0 }: { value: number; max: number; due?: number }) {
  const pct = max ? (value / max) * 100 : 0;
  const duePct = max ? (due / max) * 100 : 0;
  return (
    <div className="progress">
      <div className="progress-fill" style={{ width: `${pct}%` }} />
      {due > 0 && <div className="progress-due" style={{ width: `${duePct}%` }} />}
    </div>
  );
}

/** Renders an explanation; paragraphs are kept. */
export function Explanation({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <div className="explanation">
      {text.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
    </div>
  );
}

export function nagText(nags?: number[]) {
  return (nags ?? []).map((n) => NAG_SYMBOLS[n] ?? '').join('');
}

export function EvalBar({ info, orientation }: { info: EngineInfo | null; orientation: Color }) {
  const share = whiteShare(info);
  const whiteAhead = share >= 0.5;
  return (
    <div className={`evalbar ${orientation === 'black' ? 'flipped' : ''}`}>
      <div className="evalbar-white" style={{ height: `${share * 100}%` }} />
      <span className={`evalbar-label ${whiteAhead ? 'on-white' : 'on-black'}`}>{formatEval(info).replace('+', '')}</span>
    </div>
  );
}

export function moveNumber(ply: number) {
  return Math.ceil(ply / 2) + (ply % 2 === 1 ? '.' : '...');
}
