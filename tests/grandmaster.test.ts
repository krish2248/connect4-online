import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Book } from '../src/engine/book';
import { grandmasterMove } from '../src/engine/grandmaster';
import { Game, heuristicMove } from '../src/engine/game';
import { Position, WIDTH } from '../src/engine/position';
import { Solver } from '../src/engine/solver';
import { seeded } from '../src/kit/kit';

const book = new Book(readFileSync(new URL('../src/engine/book.bin', import.meta.url)));
const solver = new Solver();

describe('grandmaster', () => {
  it('opens in the centre', () => expect(grandmasterMove([], solver, book)).toBe(3));

  it('finds a book move for every reply to every reply, in both mirror images', () => {
    for (let a = 0; a < WIDTH; a++) {
      const asFirst = book.move(Position.fromMoves([3, a]))!;
      expect(asFirst).toBe(a === 3 ? asFirst : 6 - book.move(Position.fromMoves([3, 6 - a]))!);
      expect(book.move(Position.fromMoves([a])), `after ${a}`).toBeDefined();
    }
  });

  it('moving first, always wins', () => {
    for (let seed = 1; seed <= 24; seed++) {
      const rng = seeded(seed);
      const g = new Game();
      while (!g.over) g.play(g.moves.length % 2 === 0 ? grandmasterMove(g.moves, solver, book)! : heuristicMove(g.moves, 5, rng, 0.25));
      expect(g.winner, `seed ${seed}: ${g.moves.join('')}`).toBe(1);
    }
  }, 300_000);

  it('moving second, never loses when the opening is not in the centre', () => {
    for (let seed = 1; seed <= 18; seed++) {
      const rng = seeded(100 + seed);
      const g = Game.from([[0, 1, 2, 4, 5, 6][seed % 6]]);
      while (!g.over) g.play(g.moves.length % 2 === 1 ? grandmasterMove(g.moves, solver, book)! : heuristicMove(g.moves, 5, rng, 0.25));
      expect(g.winner, `seed ${seed}: ${g.moves.join('')}`).not.toBe(1);
    }
  }, 300_000);
});
