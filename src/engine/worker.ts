/// <reference lib="webworker" />
// All heavy thinking happens here so the board never stutters.
import { Position, WIDTH } from './position';
import { Solver, movesToEnd } from './solver';
import { Game, heuristicMove, givesAwayWin } from './game';
import { seeded, hashString } from '../kit/kit';
import type { BotId, Request, Response, Review, Puzzle } from './protocol';

const solver = new Solver();
const ORDER = [3, 2, 4, 1, 5, 0, 6];

function analyse(moves: number[], budget: number): (number | null | undefined)[] {
  return solver.analyse(Position.fromMoves(moves), budget);
}

function winsNow(g: Game, c: number): boolean {
  g.play(c);
  const won = g.winner !== 0;
  g.undo();
  return won;
}

function pickBest(scores: (number | null | undefined)[]): number | null {
  let best: number | null = null;
  for (const c of ORDER) {
    const s = scores[c];
    if (typeof s !== 'number') continue;
    if (best === null || s > (scores[best] as number)) best = c;
  }
  return best;
}

function botMove(moves: number[], bot: BotId): number {
  const g = Game.from(moves);
  const valid = g.validMoves();
  const rng = Math.random;
  switch (bot) {
    case 'rookie': {
      // takes a win most of the time, blocks half the time, otherwise anything that doesn't lose on the spot
      if (rng() < 0.75) {
        const win = valid.find((c) => winsNow(g, c));
        if (win !== undefined) return win;
      }
      if (rng() < 0.5) return heuristicMove(moves, 1);
      const safe = valid.filter((c) => !givesAwayWin(g, c));
      const pool = safe.length ? safe : valid;
      return pool[Math.floor(rng() * pool.length)];
    }
    case 'club':
      return heuristicMove(moves, 4, rng, 0.12);
    case 'expert':
      return heuristicMove(moves, 7, rng, 0);
    case 'grandmaster': {
      if (moves.length === 0) return 3;
      if (moves.length >= 8) {
        const scores = analyse(moves, 1_500_000);
        if (scores.every((s) => s !== undefined)) {
          const b = pickBest(scores);
          if (b !== null) return b;
        }
        // partially known: never pick a column proven to lose if something better is known
        const known = pickBest(scores);
        if (known !== null && (scores[known] as number) > 0) return known;
      }
      return heuristicMove(moves, 8, rng, 0);
    }
  }
}

function dailyPuzzle(dateKey: string): Puzzle {
  const rng = seeded(hashString(`connect4-daily-${dateKey}`));
  const day = new Date(`${dateKey}T12:00:00`).getDay();
  const target = [3, 2, 2, 3, 3, 4, 4][day]; // harder towards the weekend
  for (let attempt = 0; attempt < 400; attempt++) {
    const g = new Game();
    const len = 14 + Math.floor(rng() * 12);
    let ok = true;
    while (g.moves.length < len) {
      // centre-biased random, avoiding moves that end the game
      const valid = g.validMoves().filter((c) => !winsNow(g, c));
      if (!valid.length) {
        ok = false;
        break;
      }
      const weights = valid.map((c) => 4 - Math.abs(3 - c) + 1);
      let x = rng() * weights.reduce((a, b) => a + b, 0);
      let pick = valid[0];
      for (let i = 0; i < valid.length; i++) if ((x -= weights[i]) <= 0) {
        pick = valid[i];
        break;
      }
      g.play(pick);
    }
    if (!ok || g.over) continue;
    const P = Position.fromMoves(g.moves);
    if (P.canWinNext()) continue;
    const scores = solver.analyse(P, 300_000);
    if (scores.some((s) => s === undefined)) continue;
    const wins = scores.map((s, c) => ({ s, c })).filter((x) => typeof x.s === 'number' && x.s > 0);
    if (wins.length !== 1) continue; // exactly one winning move: a real puzzle
    const winIn = movesToEnd(wins[0].s as number, P.moves);
    if (winIn !== target) continue;
    return { moves: g.moves, winIn, solution: wins[0].c, dateKey };
  }
  // fallback: any forced win
  return { moves: [3, 3, 4, 4, 2, 5, 2], winIn: 2, solution: 1, dateKey };
}

function review(moves: number[], post: (r: Response) => void, id: number): Review {
  const out: Review = { plies: [] };
  for (let i = 0; i < moves.length; i++) {
    const before = moves.slice(0, i);
    const scores = before.length < 6 ? Array(WIDTH).fill(undefined) : analyse(before, 400_000);
    const chosen = scores[moves[i]];
    const known = scores.filter((s) => typeof s === 'number') as number[];
    const best = known.length === scores.filter((s) => s !== null).length && known.length ? Math.max(...known) : undefined;
    let tag: Review['plies'][number]['tag'] = 'unknown';
    if (typeof chosen === 'number' && best !== undefined) {
      const cls = (s: number) => Math.sign(s);
      if (chosen === best) tag = 'best';
      else if (cls(chosen) === cls(best)) tag = 'good';
      else if (cls(best) > 0 && chosen === 0) tag = 'mistake';
      else tag = 'blunder';
    } else if (before.length < 6) tag = 'book';
    out.plies.push({ col: moves[i], scores, chosen, best, tag });
    post({ id, type: 'progress', done: i + 1, total: moves.length });
  }
  return out;
}

self.onmessage = (e: MessageEvent<Request>) => {
  const req = e.data;
  const post = (r: Response) => (self as unknown as Worker).postMessage(r);
  try {
    if (req.type === 'analyse') post({ id: req.id, type: 'analyse', scores: analyse(req.moves, req.budget ?? 2_000_000) });
    else if (req.type === 'bot') post({ id: req.id, type: 'bot', col: botMove(req.moves, req.bot) });
    else if (req.type === 'daily') post({ id: req.id, type: 'daily', puzzle: dailyPuzzle(req.dateKey) });
    else if (req.type === 'review') post({ id: req.id, type: 'review', review: review(req.moves, post, req.id) });
  } catch (err) {
    post({ id: req.id, type: 'error', message: String((err as Error).message ?? err) });
  }
};
