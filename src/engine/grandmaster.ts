// The Grandmaster: opening book, then exact search. Never gives away a won or drawn position.
import { Position } from './position';
import type { Solver } from './solver';
import type { Book } from './book';

const ORDER = [3, 2, 4, 1, 5, 0, 6];

/** Best column, or null if neither the book nor the search can settle the position. */
export function grandmasterMove(moves: number[], solver: Solver, book: Book | null): number | null {
  const P = Position.fromMoves(moves);
  const fromBook = book?.move(P);
  if (fromBook !== undefined) return fromBook;
  if (moves.length < 8) return null;

  // Exact scores where they come quickly (so it also wins fast), otherwise at least win/draw/loss.
  const scores = solver.analyse(P, 600_000);
  let best: number | null = null;
  let bestScore = -Infinity;
  for (const c of ORDER) {
    let s = scores[c];
    if (s === null) continue;
    if (s === undefined) {
      if (bestScore > 0) continue; // already winning
      P.play(c);
      const o = solver.outcome(P, 20_000_000);
      P.undo(c);
      if (o === null) return null;
      s = -o * 0.5; // a win or loss of unknown length ranks between a draw and any known score
    }
    if (s > bestScore) {
      bestScore = s;
      best = c;
    }
  }
  return best;
}
