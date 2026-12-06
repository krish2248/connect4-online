// Connect 4 position as per-column bitboards (7 columns × 6 rows).
// JavaScript bitwise operators are 32-bit, so instead of one 49-bit board we keep one small
// integer per column: bit r set = a stone at row r (0 = bottom). `cur` holds the stones of the
// player to move, `mask` holds all stones. Same idea as Pascal Pons' solver, column-sliced.
export const WIDTH = 7;
export const HEIGHT = 6;
export const CELLS = WIDTH * HEIGHT;
const FULL = (1 << HEIGHT) - 1; // 0b111111
export const MIN_SCORE = -(CELLS / 2) + 3;
export const MAX_SCORE = (CELLS + 1) / 2 - 3;

export class Position {
  cur = new Uint8Array(WIDTH);
  mask = new Uint8Array(WIDTH);
  moves = 0;

  static fromMoves(seq: number[] | string): Position {
    const p = new Position();
    const arr = typeof seq === 'string' ? [...seq].map((c) => Number(c) - 1) : seq;
    for (const c of arr) {
      if (!p.canPlay(c) || p.isWinningMove(c)) throw new Error(`invalid sequence at column ${c}`);
      p.play(c);
    }
    return p;
  }

  clone(): Position {
    const p = new Position();
    p.cur.set(this.cur);
    p.mask.set(this.mask);
    p.moves = this.moves;
    return p;
  }

  canPlay(c: number): boolean {
    return c >= 0 && c < WIDTH && (this.mask[c] & (1 << (HEIGHT - 1))) === 0;
  }

  /** Height of the next free cell in column c. */
  height(c: number): number {
    let h = 0;
    let m = this.mask[c];
    while (m & 1) (h++, (m >>= 1));
    return h;
  }

  play(c: number): void {
    for (let i = 0; i < WIDTH; i++) this.cur[i] ^= this.mask[i];
    this.mask[c] |= this.mask[c] + 1;
    this.moves++;
  }

  undo(c: number): void {
    this.mask[c] >>= 1;
    for (let i = 0; i < WIDTH; i++) this.cur[i] ^= this.mask[i];
    this.moves--;
  }

  /** Unique key (< 2^49): sum of (cur + mask) per column in base 128. */
  key(): number {
    let k = 0;
    for (let c = WIDTH - 1; c >= 0; c--) k = k * 128 + this.cur[c] + this.mask[c];
    return k;
  }

  /** Key of the mirrored position (positions are symmetric). */
  mirrorKey(): number {
    let k = 0;
    for (let c = 0; c < WIDTH; c++) k = k * 128 + this.cur[c] + this.mask[c];
    return k;
  }

  /** Per-column bit of the next free cell (0 if full). */
  possible(out: Uint8Array): Uint8Array {
    for (let c = 0; c < WIDTH; c++) out[c] = (this.mask[c] + 1) & FULL;
    return out;
  }

  /** Cells (per column) where stones `p` would complete a four, restricted to empty cells. */
  static winningCells(p: Uint8Array, mask: Uint8Array, out: Uint8Array): Uint8Array {
    for (let c = 0; c < WIDTH; c++) {
      // vertical: three below
      let r = (p[c] << 1) & (p[c] << 2) & (p[c] << 3);
      // horizontal
      const l1 = c >= 1 ? p[c - 1] : 0, l2 = c >= 2 ? p[c - 2] : 0, l3 = c >= 3 ? p[c - 3] : 0;
      const r1 = c + 1 < WIDTH ? p[c + 1] : 0, r2 = c + 2 < WIDTH ? p[c + 2] : 0, r3 = c + 3 < WIDTH ? p[c + 3] : 0;
      r |= (l1 & l2 & l3) | (r1 & r2 & r3) | (l1 & l2 & r1) | (l1 & r1 & r2);
      // diagonal rising to the right: column c-k is k rows lower
      let a1 = l1 << 1, a2 = l2 << 2, a3 = l3 << 3, b1 = r1 >> 1, b2 = r2 >> 2, b3 = r3 >> 3;
      r |= (a1 & a2 & a3) | (b1 & b2 & b3) | (a1 & a2 & b1) | (a1 & b1 & b2);
      // diagonal falling to the right
      a1 = l1 >> 1; a2 = l2 >> 2; a3 = l3 >> 3; b1 = r1 << 1; b2 = r2 << 2; b3 = r3 << 3;
      r |= (a1 & a2 & a3) | (b1 & b2 & b3) | (a1 & a2 & b1) | (a1 & b1 & b2);
      out[c] = r & FULL & ~mask[c];
    }
    return out;
  }

  private tmpA = new Uint8Array(WIDTH);
  private tmpB = new Uint8Array(WIDTH);
  private tmpC = new Uint8Array(WIDTH);

  isWinningMove(c: number): boolean {
    if (!this.canPlay(c)) return false;
    const w = Position.winningCells(this.cur, this.mask, this.tmpA);
    return (w[c] & ((this.mask[c] + 1) & FULL)) !== 0;
  }

  canWinNext(): boolean {
    const w = Position.winningCells(this.cur, this.mask, this.tmpA);
    for (let c = 0; c < WIDTH; c++) if (w[c] & ((this.mask[c] + 1) & FULL)) return true;
    return false;
  }

  /** Columns that don't hand the opponent an immediate win (bitmask over columns). */
  nonLosingColumns(): number {
    const opp = this.tmpB;
    for (let c = 0; c < WIDTH; c++) opp[c] = this.cur[c] ^ this.mask[c];
    const oppWin = Position.winningCells(opp, this.mask, this.tmpC);
    let forced = -1;
    let forcedCount = 0;
    for (let c = 0; c < WIDTH; c++) {
      const poss = (this.mask[c] + 1) & FULL;
      if (poss & oppWin[c]) {
        forcedCount++;
        forced = c;
      }
    }
    if (forcedCount > 1) return 0;
    let cols = 0;
    for (let c = 0; c < WIDTH; c++) {
      const poss = (this.mask[c] + 1) & FULL;
      if (!poss) continue;
      if (forcedCount === 1 && c !== forced) continue;
      if ((oppWin[c] >> 1) & poss) continue; // opponent would win right on top
      cols |= 1 << c;
    }
    return cols;
  }

  /** Move-ordering score: how many winning cells the current player has after playing c. */
  moveScore(c: number): number {
    const bit = (this.mask[c] + 1) & FULL;
    this.cur[c] |= bit;
    this.mask[c] |= bit;
    const w = Position.winningCells(this.cur, this.mask, this.tmpA);
    this.cur[c] &= ~bit;
    this.mask[c] &= ~bit;
    let n = 0;
    for (let i = 0; i < WIDTH; i++) {
      let v = w[i];
      while (v) (v &= v - 1), n++;
    }
    return n;
  }
}

/** Plain 2D rules used by the UI, the online server and tests (board[col][row], 0 = empty). */
export type Cell = 0 | 1 | 2;
export interface WinLine {
  cells: [number, number][];
}

export function findWin(board: Cell[][], col: number, row: number): WinLine | null {
  const p = board[col][row];
  if (!p) return null;
  for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const cells: [number, number][] = [[col, row]];
    for (const s of [1, -1]) {
      let c = col + dc * s;
      let r = row + dr * s;
      while (c >= 0 && c < WIDTH && r >= 0 && r < HEIGHT && board[c][r] === p) {
        cells.push([c, r]);
        c += dc * s;
        r += dr * s;
      }
    }
    if (cells.length >= 4) return { cells };
  }
  return null;
}
