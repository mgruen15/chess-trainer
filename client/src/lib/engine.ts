// Stockfish (WASM, single-threaded) running in a Web Worker.

export interface EngineInfo {
  depth: number;
  /** Centipawns from White's point of view (null when a mate score is given). */
  cp: number | null;
  /** Moves to mate from White's point of view (positive = White mates). */
  mate: number | null;
  pv: string[];
}

interface SearchRequest {
  fen: string;
  go: string;
  options: Record<string, string | number | boolean>;
  onInfo?: (info: EngineInfo) => void;
  resolve: (best: { move: string | null; info: EngineInfo | null }) => void;
}

export class Engine {
  private worker: Worker;
  private ready: Promise<void>;
  private current: SearchRequest | null = null;
  private queued: SearchRequest | null = null;
  private lastInfo: EngineInfo | null = null;
  private waiters: { token: string; resolve: () => void }[] = [];

  constructor() {
    this.worker = new Worker('/stockfish/stockfish-19-lite-single.js');
    this.worker.onmessage = (e) => this.onLine(String(e.data));
    this.ready = (async () => {
      await this.sendAndWait('uci', 'uciok');
      await this.sendAndWait('isready', 'readyok');
    })();
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd);
  }

  private sendAndWait(cmd: string, token: string): Promise<void> {
    return new Promise((resolve) => {
      this.waiters.push({ token, resolve });
      this.send(cmd);
    });
  }

  private onLine(line: string) {
    const w = this.waiters.findIndex((x) => line.startsWith(x.token));
    if (w >= 0) {
      this.waiters[w].resolve();
      this.waiters.splice(w, 1);
      return;
    }
    if (line.startsWith('info') && line.includes(' pv ') && this.current && !this.queued) {
      const info = parseInfo(line, this.current.fen);
      if (info) {
        this.lastInfo = info;
        this.current.onInfo?.(info);
      }
    } else if (line.startsWith('bestmove')) {
      const req = this.current;
      this.current = null;
      const move = line.split(' ')[1];
      if (req) req.resolve({ move: move && move !== '(none)' ? move : null, info: this.lastInfo });
      this.lastInfo = null;
      if (this.queued) {
        const next = this.queued;
        this.queued = null;
        void this.start(next);
      }
    }
  }

  private async start(req: SearchRequest) {
    await this.ready;
    this.current = req;
    this.lastInfo = null;
    for (const [k, v] of Object.entries(req.options)) this.send(`setoption name ${k} value ${v}`);
    this.send(`position fen ${req.fen}`);
    this.send(req.go);
  }

  /** Starts a search, cancelling whatever is running. */
  search(fen: string, go: string, options: SearchRequest['options'] = {}, onInfo?: (i: EngineInfo) => void) {
    return new Promise<{ move: string | null; info: EngineInfo | null }>((resolve) => {
      const req: SearchRequest = { fen, go, options, onInfo, resolve };
      if (this.current) {
        if (this.queued) this.queued.resolve({ move: null, info: null });
        this.queued = req;
        this.send('stop');
      } else {
        void this.start(req);
      }
    });
  }

  stop() {
    if (this.queued) {
      this.queued.resolve({ move: null, info: null });
      this.queued = null;
    }
    if (this.current) this.send('stop');
  }

  terminate() {
    this.worker.terminate();
  }
}

function parseInfo(line: string, fen: string): EngineInfo | null {
  const depth = /\bdepth (\d+)/.exec(line);
  const cp = /\bscore cp (-?\d+)/.exec(line);
  const mate = /\bscore mate (-?\d+)/.exec(line);
  const pv = /\bpv (.+)$/.exec(line);
  if (/\bmultipv (\d+)/.exec(line)?.[1] && /\bmultipv (\d+)/.exec(line)![1] !== '1') return null;
  if (!depth || (!cp && !mate)) return null;
  const sign = fen.split(' ')[1] === 'b' ? -1 : 1;
  return {
    depth: Number(depth[1]),
    cp: cp ? Number(cp[1]) * sign : null,
    mate: mate ? Number(mate[1]) * sign : null,
    pv: pv ? pv[1].trim().split(/\s+/) : [],
  };
}

/** Playing strength presets. */
export const LEVELS: { label: string; elo: string; options: Record<string, string | number | boolean>; go: string }[] = [
  { label: 'Beginner', elo: '~600', options: { UCI_LimitStrength: false, 'Skill Level': 0 }, go: 'go depth 1' },
  { label: 'Novice', elo: '~900', options: { UCI_LimitStrength: false, 'Skill Level': 2 }, go: 'go depth 3' },
  { label: 'Casual', elo: '~1200', options: { UCI_LimitStrength: false, 'Skill Level': 5 }, go: 'go depth 5' },
  { label: 'Club', elo: '1400', options: { 'Skill Level': 20, UCI_LimitStrength: true, UCI_Elo: 1400 }, go: 'go movetime 400' },
  { label: 'Strong club', elo: '1700', options: { 'Skill Level': 20, UCI_LimitStrength: true, UCI_Elo: 1700 }, go: 'go movetime 500' },
  { label: 'Expert', elo: '2000', options: { 'Skill Level': 20, UCI_LimitStrength: true, UCI_Elo: 2000 }, go: 'go movetime 600' },
  { label: 'Master', elo: '2400', options: { 'Skill Level': 20, UCI_LimitStrength: true, UCI_Elo: 2400 }, go: 'go movetime 800' },
  { label: 'Full strength', elo: '3000+', options: { 'Skill Level': 20, UCI_LimitStrength: false }, go: 'go movetime 1200' },
];

export function formatEval(info: EngineInfo | null): string {
  if (!info) return '…';
  if (info.mate !== null) return `${info.mate > 0 ? '' : '-'}M${Math.abs(info.mate)}`;
  const v = (info.cp ?? 0) / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

/** 0..1 share of the eval bar that belongs to White. */
export function whiteShare(info: EngineInfo | null): number {
  if (!info) return 0.5;
  if (info.mate !== null) return info.mate > 0 ? 1 : 0;
  const cp = info.cp ?? 0;
  return 1 / (1 + Math.exp(-cp / 250));
}

export function uciToMove(uci: string) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined };
}
