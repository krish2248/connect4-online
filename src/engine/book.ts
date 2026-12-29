// Opening book for the Grandmaster: for every position it can meet with fewer than 12 stones, a
// column that keeps the best possible result. Computed offline with a full win/draw/loss search.
// Format of book.bin: sorted position keys as base-128 varints of (key − previous key) × 8 + column.
import { Position, WIDTH } from './position';

export class Book {
  private cols = new Map<number, number>();

  constructor(bytes: Uint8Array) {
    let key = 0;
    for (let i = 0; i < bytes.length; ) {
      let v = 0;
      let unit = 1;
      while (bytes[i] >= 128) {
        v += (bytes[i++] - 128) * unit;
        unit *= 128;
      }
      v += bytes[i++] * unit;
      key += Math.floor(v / 8);
      this.cols.set(key, v % 8);
    }
  }

  get size(): number {
    return this.cols.size;
  }

  /** The book column, or undefined if the position isn't in the book. */
  move(P: Position): number | undefined {
    const key = P.key();
    const mirrored = P.mirrorKey();
    if (key <= mirrored) return this.cols.get(key);
    const c = this.cols.get(mirrored);
    return c === undefined ? undefined : WIDTH - 1 - c;
  }
}
