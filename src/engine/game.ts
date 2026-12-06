// Game model used by the UI: move list + 2D board + result. Pure, no DOM.
import { WIDTH, HEIGHT, findWin, type Cell, type WinLine } from './position';

export type Player = 1 | 2;

export class Game {
  board: Cell[][] = Array.from({ length: WIDTH }, () => Array<Cell>(HEIGHT).fill(0));
  moves: number[] = [];
  winner: Player | 0 = 0;
  winLine: WinLine | null = null;
  draw = false;

  static from(moves: number[]): Game {
    const g = new Game();
    for (const m of moves) g.play(m);
    return g;
  }

  get turn(): Player {
    return (this.moves.length % 2 === 0 ? 1 : 2) as Player;
  }

  get over(): boolean {
    return this.winner !== 0 || this.draw;
  }

  height(c: number): number {
    return this.board[c].indexOf(0) === -1 ? HEIGHT : this.board[c].indexOf(0);
  }

  canPlay(c: number): boolean {
    return !this.over && Number.isInteger(c) && c >= 0 && c < WIDTH && this.board[c][HEIGHT - 1] === 0;
  }

  /** Returns the row the stone landed on, or -1 for an illegal move. */
  play(c: number): number {
    if (!this.canPlay(c)) return -1;
    const r = this.height(c);
    const p = this.turn;
    this.board[c][r] = p;
    this.moves.push(c);
    const w = findWin(this.board, c, r);
    if (w) {
      this.winner = p;
      this.winLine = w;
    } else if (this.moves.length === WIDTH * HEIGHT) this.draw = true;
    return r;
  }

  undo(): number | null {
    const c = this.moves.pop();
    if (c === undefined) return null;
    this.board[c][this.height(c) - 1] = 0;
    this.winner = 0;
    this.winLine = null;
    this.draw = false;
    return c;
  }

  validMoves(): number[] {
    return [...Array(WIDTH).keys()].filter((c) => this.canPlay(c));
  }
}

// ---------------------------------------------------------------- heuristic minimax
// Ported from the original server bot (server/ai.js): window scoring, centre bonus,
// alpha-beta, centre-first ordering. Used for the "human-feeling" bot personalities.
const CENTRE_ORDER = [3, 2, 4, 1, 5, 0, 6];
const WIN = 1_000_000;

function scoreWindow(a: Cell, b: Cell, c: Cell, d: Cell, me: Player): number {
  let mine = 0;
  let theirs = 0;
  for (const x of [a, b, c, d]) {
    if (x === me) mine++;
    else if (x !== 0) theirs++;
  }
  if (mine && theirs) return 0;
  if (mine === 3) return 8;
  if (mine === 2) return 3;
  if (theirs === 3) return -10;
  if (theirs === 2) return -3;
  return 0;
}

function evaluate(b: Cell[][], me: Player): number {
  let s = 0;
  for (let r = 0; r < HEIGHT; r++) s += b[3][r] === me ? 3 : b[3][r] ? -3 : 0;
  for (let c = 0; c < WIDTH; c++)
    for (let r = 0; r < HEIGHT; r++) {
      if (c + 3 < WIDTH) s += scoreWindow(b[c][r], b[c + 1][r], b[c + 2][r], b[c + 3][r], me);
      if (r + 3 < HEIGHT) s += scoreWindow(b[c][r], b[c][r + 1], b[c][r + 2], b[c][r + 3], me);
      if (c + 3 < WIDTH && r + 3 < HEIGHT) s += scoreWindow(b[c][r], b[c + 1][r + 1], b[c + 2][r + 2], b[c + 3][r + 3], me);
      if (c + 3 < WIDTH && r - 3 >= 0) s += scoreWindow(b[c][r], b[c + 1][r - 1], b[c + 2][r - 2], b[c + 3][r - 3], me);
    }
  return s;
}

function minimax(g: Game, depth: number, alpha: number, beta: number, me: Player): number {
  if (g.winner) return g.winner === me ? WIN + depth : -WIN - depth;
  if (g.draw) return 0;
  if (depth === 0) return evaluate(g.board, me);
  const maximizing = g.turn === me;
  let best = maximizing ? -Infinity : Infinity;
  for (const c of CENTRE_ORDER) {
    if (!g.canPlay(c)) continue;
    g.play(c);
    const v = minimax(g, depth - 1, alpha, beta, me);
    g.undo();
    if (maximizing) {
      best = Math.max(best, v);
      alpha = Math.max(alpha, v);
    } else {
      best = Math.min(best, v);
      beta = Math.min(beta, v);
    }
    if (alpha >= beta) break;
  }
  return best;
}

export function heuristicMove(moves: number[], depth: number, rng: () => number = Math.random, randomness = 0): number {
  const g = Game.from(moves);
  const me = g.turn;
  const valid = g.validMoves();
  // immediate win, then immediate block
  for (const who of [me, (3 - me) as Player]) {
    for (const c of valid) {
      const h = g.height(c);
      g.board[c][h] = who;
      const won = !!findWinAt(g, c, h);
      g.board[c][h] = 0;
      if (won) return c;
    }
  }
  if (randomness && rng() < randomness) {
    const safe = valid.filter((c) => !givesAwayWin(g, c));
    const pool = safe.length ? safe : valid;
    return pool[Math.floor(rng() * pool.length)];
  }
  let best = valid[0];
  let bestV = -Infinity;
  for (const c of CENTRE_ORDER) {
    if (!g.canPlay(c)) continue;
    g.play(c);
    const v = minimax(g, depth - 1, -Infinity, Infinity, me);
    g.undo();
    if (v > bestV) {
      bestV = v;
      best = c;
    }
  }
  return best;
}

function findWinAt(g: Game, c: number, r: number) {
  return findWin(g.board, c, r);
}

/** Would playing c let the opponent win immediately on top of it? */
export function givesAwayWin(g: Game, c: number): boolean {
  if (!g.canPlay(c)) return true;
  g.play(c);
  let bad = false;
  for (const o of g.validMoves()) {
    g.play(o);
    if (g.winner) bad = true;
    g.undo();
    if (bad) break;
  }
  g.undo();
  return bad;
}
