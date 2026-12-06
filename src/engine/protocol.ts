export type BotId = 'rookie' | 'club' | 'expert' | 'grandmaster';
export type Scores = (number | null | undefined)[];

export interface Puzzle {
  moves: number[];
  winIn: number;
  solution: number;
  dateKey: string;
}

export interface Review {
  plies: { col: number; scores: Scores; chosen: number | null | undefined; best: number | undefined; tag: 'best' | 'good' | 'mistake' | 'blunder' | 'book' | 'unknown' }[];
}

export type Request =
  | { id: number; type: 'analyse'; moves: number[]; budget?: number }
  | { id: number; type: 'bot'; moves: number[]; bot: BotId }
  | { id: number; type: 'daily'; dateKey: string }
  | { id: number; type: 'review'; moves: number[] };

export type Response =
  | { id: number; type: 'analyse'; scores: Scores }
  | { id: number; type: 'bot'; col: number }
  | { id: number; type: 'daily'; puzzle: Puzzle }
  | { id: number; type: 'review'; review: Review }
  | { id: number; type: 'progress'; done: number; total: number }
  | { id: number; type: 'error'; message: string };

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
export type RequestBody = DistributiveOmit<Request, 'id'>;

/** Promise-based client for the engine worker. */
export class Engine {
  private worker: Worker;
  private seq = 0;
  private pending = new Map<number, { resolve: (r: Response) => void; reject: (e: Error) => void; onProgress?: (done: number, total: number) => void }>();

  constructor() {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<Response>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      if (e.data.type === 'progress') return p.onProgress?.(e.data.done, e.data.total);
      this.pending.delete(e.data.id);
      if (e.data.type === 'error') p.reject(new Error(e.data.message));
      else p.resolve(e.data);
    };
  }

  private call<T extends Response['type']>(body: RequestBody, onProgress?: (d: number, t: number) => void): Promise<Extract<Response, { type: T }>> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (r: Response) => void, reject, onProgress });
      this.worker.postMessage({ ...body, id });
    });
  }

  analyse(moves: number[], budget?: number) {
    return this.call<'analyse'>({ type: 'analyse', moves, budget }).then((r) => r.scores);
  }
  bot(moves: number[], bot: BotId) {
    return this.call<'bot'>({ type: 'bot', moves, bot }).then((r) => r.col);
  }
  daily(dateKey: string) {
    return this.call<'daily'>({ type: 'daily', dateKey }).then((r) => r.puzzle);
  }
  review(moves: number[], onProgress?: (d: number, t: number) => void) {
    return this.call<'review'>({ type: 'review', moves }, onProgress).then((r) => r.review);
  }
}
