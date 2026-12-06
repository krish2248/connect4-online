import { describe, it, expect } from 'vitest';
import { Position, WIDTH, CELLS } from '../src/engine/position';
import { Solver, movesToEnd, describe as describeScore } from '../src/engine/solver';
import { Game, heuristicMove } from '../src/engine/game';
import { seeded } from '../src/kit/kit';

// Independent brute-force scorer in Pons' convention, for checking the solver.
function brute(g: Game): number {
  const n = g.moves.length;
  let best = -Infinity;
  for (const c of g.validMoves()) {
    g.play(c);
    const v = g.winner ? (CELLS + 1 - n) >> 1 : g.draw ? 0 : -brute(g);
    g.undo();
    if (v > best) best = v;
  }
  return best === -Infinity ? 0 : best;
}

function randomLateGame(rng: () => number, stones: number): number[] | null {
  const g = new Game();
  while (g.moves.length < stones) {
    const v = g.validMoves();
    const c = v[Math.floor(rng() * v.length)];
    g.play(c);
    if (g.over) return null;
  }
  // skip positions where the side to move can already win (trivial)
  return g.moves;
}

describe('rules', () => {
  const winAfter = (seq: number[]) => Game.from(seq).winner;
  it('detects horizontal, vertical and both diagonal wins', () => {
    expect(winAfter([0, 0, 1, 1, 2, 2, 3])).toBe(1); // horizontal
    expect(winAfter([0, 1, 0, 1, 0, 1, 0])).toBe(1); // vertical
    expect(winAfter([0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3])).toBe(1); // diagonal /
    expect(winAfter([6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3])).toBe(1); // diagonal \
  });
  it('rejects illegal moves and moves after the game ends', () => {
    const g = Game.from([0, 0, 0, 0, 0, 0]);
    expect(g.play(0)).toBe(-1); // full column
    expect(g.play(7)).toBe(-1);
    expect(g.play(-1)).toBe(-1);
    const w = Game.from([0, 1, 0, 1, 0, 1, 0]);
    expect(w.play(2)).toBe(-1);
  });
  it('detects a draw on a full board with no four', () => {
    // a known drawn fill order
    const seq = [0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 2, 3, 2, 3, 2, 3, 3, 2, 3, 2, 3, 2, 4, 5, 4, 5, 4, 5, 5, 4, 5, 4, 5, 4, 6, 6, 6, 6, 6, 6];
    const g = Game.from(seq);
    expect(g.winner).toBe(0);
    expect(g.draw).toBe(true);
  });
  it('undo restores the board', () => {
    const g = Game.from([3, 3, 4]);
    g.undo();
    expect(g.board[4][0]).toBe(0);
    expect(g.turn).toBe(1);
  });
});

describe('bitboard position agrees with the 2D rules', () => {
  it('isWinningMove matches Game on random positions', () => {
    const rng = seeded(11);
    for (let t = 0; t < 300; t++) {
      const moves = randomLateGame(rng, Math.floor(rng() * 30));
      if (!moves) continue;
      const P = Position.fromMoves(moves);
      const g = Game.from(moves);
      for (let c = 0; c < WIDTH; c++) {
        if (!g.canPlay(c)) {
          expect(P.canPlay(c)).toBe(false);
          continue;
        }
        g.play(c);
        expect(P.isWinningMove(c)).toBe(g.winner !== 0);
        g.undo();
      }
    }
  });
});

describe('solver', () => {
  const solver = new Solver();
  it('matches brute force on 150 random late positions', () => {
    const rng = seeded(5);
    let checked = 0;
    while (checked < 150) {
      const moves = randomLateGame(rng, 30 + Math.floor(rng() * 6));
      if (!moves) continue;
      const P = Position.fromMoves(moves);
      expect(solver.solve(P)).toBe(brute(Game.from(moves)));
      checked++;
    }
  });
  it('takes an immediate win and reports win in 1', () => {
    const moves = [0, 6, 0, 6, 0, 6]; // first player wins by playing column 0
    const P = Position.fromMoves(moves);
    const scores = solver.analyse(P, 50_000);
    expect(describeScore(scores[0], P.moves)).toBe('win in 1');
    expect(scores.indexOf(Math.max(...(scores.filter((s) => typeof s === 'number') as number[])))).toBe(0);
  });
  it('sees that failing to block loses in 1', () => {
    const P = Position.fromMoves([0, 6, 0, 6, 0]); // second player must block column 0
    const scores = solver.analyse(P, 50_000);
    expect(describeScore(scores[1], P.moves)).toBe('lose in 1');
    expect(describeScore(scores[0], P.moves)).not.toBe('lose in 1');
  });
  it('returns null when the node budget runs out', () => {
    expect(solver.solve(new Position(), 1000)).toBeNull();
  });
  it('movesToEnd is consistent', () => {
    expect(movesToEnd((CELLS + 1 - 10) >> 1, 10)).toBe(1);
  });
});

describe('heuristic bot', () => {
  it('takes a winning move when one exists', () => {
    expect(heuristicMove([0, 6, 1, 6, 2, 5], 4)).toBe(3);
  });
  it('blocks the opponent’s immediate win', () => {
    expect(heuristicMove([0, 6, 1, 6, 2], 4)).toBe(3);
  });
});
