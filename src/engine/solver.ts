// Perfect-play Connect 4 solver (after Pascal Pons, "Solving Connect 4"):
// negamax + alpha-beta + transposition table + threat-based move ordering +
// iterative null-window search. Scores: positive = side to move wins; the larger,
// the sooner. A node budget makes it safe to call from the UI: if the budget runs out
// the result is `null` (unknown) rather than a wrong answer.
import { Position, WIDTH, CELLS, MIN_SCORE } from './position';

const TT_SIZE = (1 << 21) + 7; // prime-ish, ~2M entries
const ORDER = [3, 2, 4, 1, 5, 0, 6];

class OutOfBudget extends Error {}

export class Solver {
  private keys = new Float64Array(TT_SIZE);
  private vals = new Int8Array(TT_SIZE);
  nodes = 0;
  private budget = Infinity;

  reset(): void {
    this.keys.fill(0);
    this.vals.fill(0);
  }

  private ttGet(k: number): number {
    const i = k % TT_SIZE;
    return this.keys[i] === k ? this.vals[i] : 0;
  }

  private ttPut(k: number, v: number): void {
    const i = k % TT_SIZE;
    this.keys[i] = k;
    this.vals[i] = v;
  }

  private negamax(P: Position, alpha: number, beta: number): number {
    if (++this.nodes > this.budget) throw new OutOfBudget();
    const next = P.nonLosingColumns();
    if (next === 0) return -((CELLS - P.moves) >> 1);
    if (P.moves >= CELLS - 2) return 0;

    let min = -((CELLS - 2 - P.moves) >> 1);
    if (alpha < min) {
      alpha = min;
      if (alpha >= beta) return alpha;
    }
    let max = (CELLS - 1 - P.moves) >> 1;
    const key = P.key();
    let v = this.ttGet(key);
    if (!v) v = this.ttGet(P.mirrorKey());
    if (v) max = v + MIN_SCORE - 1;
    if (beta > max) {
      beta = max;
      if (alpha >= beta) return beta;
    }

    // order candidate columns by number of threats they create (insertion sort, centre first on ties)
    const cols: number[] = [];
    const scores: number[] = [];
    for (let i = WIDTH - 1; i >= 0; i--) {
      const c = ORDER[i];
      if (!(next & (1 << c))) continue;
      const s = P.moveScore(c);
      let j = cols.length;
      cols.push(c);
      scores.push(s);
      while (j > 0 && scores[j - 1] > s) {
        cols[j] = cols[j - 1];
        scores[j] = scores[j - 1];
        j--;
      }
      cols[j] = c;
      scores[j] = s;
    }
    for (let i = cols.length - 1; i >= 0; i--) {
      const c = cols[i];
      P.play(c);
      const score = -this.negamax(P, -beta, -alpha);
      P.undo(c);
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }
    this.ttPut(key, alpha - MIN_SCORE + 1);
    return alpha;
  }

  /** Exact score of P for the side to move, or null if the node budget ran out. */
  solve(original: Position, budget = Infinity): number | null {
    // Search on a copy: running out of budget unwinds mid-search without undoing moves.
    const P = original.clone();
    this.nodes = 0;
    this.budget = budget;
    if (P.canWinNext()) return (CELLS + 1 - P.moves) >> 1;
    let min = -((CELLS - P.moves) >> 1);
    let max = (CELLS + 1 - P.moves) >> 1;
    try {
      while (min < max) {
        let med = min + Math.trunc((max - min) / 2);
        if (med <= 0 && Math.trunc(min / 2) < med) med = Math.trunc(min / 2);
        else if (med >= 0 && Math.trunc(max / 2) > med) med = Math.trunc(max / 2);
        const r = this.negamax(P, med, med + 1);
        if (r <= med) max = r;
        else min = r;
      }
      return min;
    } catch (e) {
      if (e instanceof OutOfBudget) return null;
      throw e;
    }
  }

  /** 1 = the side to move wins, 0 = draw, -1 = loses, null = budget ran out. Much faster than an exact score. */
  outcome(original: Position, budget = Infinity): number | null {
    if (original.canWinNext()) return 1;
    this.nodes = 0;
    this.budget = budget;
    try {
      if (this.negamax(original.clone(), 0, 1) > 0) return 1;
      return this.negamax(original.clone(), -1, 0) < 0 ? -1 : 0;
    } catch (e) {
      if (e instanceof OutOfBudget) return null;
      throw e;
    }
  }

  /**
   * Score of each column for the side to move (null = full column, undefined = unknown).
   * Positive = win, 0 = draw, negative = loss.
   */
  analyse(P: Position, budgetPerColumn = 2_000_000): (number | null | undefined)[] {
    // Empty board: known theory (Allis / Allen 1988; Pons' solver gives the same scores).
    if (P.moves === 0) return [-2, -1, 0, 1, 0, -1, -2];
    const out: (number | null | undefined)[] = [];
    for (let c = 0; c < WIDTH; c++) {
      if (!P.canPlay(c)) out.push(null);
      else if (P.isWinningMove(c)) out.push((CELLS + 1 - P.moves) >> 1);
      else {
        P.play(c);
        const s = this.solve(P, budgetPerColumn);
        P.undo(c);
        out.push(s === null ? undefined : -s);
      }
    }
    return out;
  }
}

/** Number of the side-to-move's own moves until the game ends, from a score at a position with `moves` stones. */
export function movesToEnd(score: number, moves: number): number {
  if (score > 0) return ((CELLS + 1 - moves) >> 1) - score + 1;
  if (score < 0) return ((CELLS - moves) >> 1) + score + 1;
  return 0;
}

export function describe(score: number | null | undefined, moves: number): string {
  if (score === null) return 'full';
  if (score === undefined) return '?';
  if (score === 0) return 'draw';
  const n = movesToEnd(score, moves);
  return score > 0 ? `win in ${n}` : `lose in ${n}`;
}
