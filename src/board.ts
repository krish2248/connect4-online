import { WIDTH, HEIGHT, type Cell } from './engine/position';
import { prefersReducedMotion, tone, noise, currentTheme } from './kit/kit';
import type { Scores } from './engine/protocol';
import { describe } from './engine/solver';

export interface BoardOpts {
  onColumn: (c: number) => void;
}

const hole = (c: number, r: number) => ({ cx: (c + 0.5) * 100, cy: (HEIGHT - r - 0.5) * 100 });

export class BoardView {
  el: HTMLElement;
  private discs: HTMLElement;
  private cols: HTMLButtonElement[] = [];
  private ghost: HTMLElement;
  private ascii: HTMLPreElement;
  private hintRow: HTMLElement;
  private board: Cell[][] = Array.from({ length: WIDTH }, () => Array<Cell>(HEIGHT).fill(0));
  private hover = -1;
  turnColor: 1 | 2 = 1;
  enabled = false;
  private lastMove: [number, number] | null = null;
  private winCells: [number, number][] = [];

  constructor(host: HTMLElement, private opts: BoardOpts) {
    this.el = document.createElement('div');
    this.el.className = 'board-wrap';
    const holes = Array.from({ length: WIDTH * HEIGHT }, (_, i) => {
      const { cx, cy } = hole(i % WIDTH, Math.floor(i / WIDTH));
      return `<circle cx="${cx}" cy="${cy}" r="38"/>`;
    }).join('');
    this.el.innerHTML = `
      <div class="hint-row" aria-live="polite"></div>
      <div class="board" role="grid" aria-label="Connect 4 board">
        <div class="discs"></div>
        <div class="ghost disc" aria-hidden="true"></div>
        <svg class="frame" viewBox="0 0 700 600" preserveAspectRatio="none" aria-hidden="true">
          <defs><mask id="holes"><rect width="700" height="600" fill="#fff"/><g fill="#000">${holes}</g></mask>
          <pattern id="woodgrain" width="140" height="600" patternUnits="userSpaceOnUse"><rect width="140" height="600" fill="#9a6234"/><path d="M10 0 C 30 150, -10 300, 14 600 M44 0 C 60 200, 30 380, 50 600 M80 0 C 96 160, 70 330, 88 600 M118 0 C 128 220, 104 400, 122 600" stroke="#7a4a24" stroke-width="5" fill="none" opacity="0.6"/><path d="M26 0 C 40 180, 18 360, 32 600 M100 0 C 112 150, 92 300, 106 600" stroke="#b4783f" stroke-width="3" fill="none" opacity="0.5"/></pattern><radialGradient id="rim" cx="50%" cy="40%" r="60%"><stop offset="0.8" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.35"/></radialGradient></defs>
          <rect class="frame-face" width="700" height="600" rx="28" mask="url(#holes)"/>
          <g class="hole-rims" fill="none">${Array.from({ length: WIDTH * HEIGHT }, (_, i) => { const { cx, cy } = hole(i % WIDTH, Math.floor(i / WIDTH)); return `<circle cx="${cx}" cy="${cy}" r="38"/>`; }).join('')}</g>
        </svg>
        <div class="cols"></div>
        <div class="sweep" aria-hidden="true"></div>
      </div>
      <pre class="ascii" aria-hidden="true"></pre>`;
    host.append(this.el);
    this.discs = this.el.querySelector('.discs')!;
    this.ghost = this.el.querySelector('.ghost')!;
    this.ascii = this.el.querySelector('.ascii')!;
    this.hintRow = this.el.querySelector('.hint-row')!;
    const colsEl = this.el.querySelector('.cols')!;
    for (let c = 0; c < WIDTH; c++) {
      const b = document.createElement('button');
      b.className = 'col';
      b.dataset.col = String(c);
      b.addEventListener('click', () => this.enabled && this.opts.onColumn(c));
      b.addEventListener('pointerenter', () => this.setHover(c));
      b.addEventListener('pointerleave', () => this.setHover(-1));
      b.addEventListener('focus', () => this.setHover(c));
      b.addEventListener('blur', () => this.setHover(-1));
      colsEl.append(b);
      this.cols.push(b);
    }
    this.renderAscii();
    this.updateLabels();
  }

  private setHover(c: number): void {
    this.hover = c;
    this.renderGhost();
    this.renderAscii();
  }

  private renderGhost(): void {
    const c = this.hover;
    const h = c >= 0 ? this.board[c].indexOf(0) : -1;
    if (!this.enabled || c < 0 || h < 0) {
      this.ghost.classList.remove('show');
      return;
    }
    this.ghost.className = `ghost disc p${this.turnColor} show`;
    this.place(this.ghost, c, h);
  }

  private place(el: HTMLElement, c: number, r: number): void {
    el.style.left = `${(c / WIDTH) * 100}%`;
    el.style.bottom = `${(r / HEIGHT) * 100}%`;
  }

  setEnabled(on: boolean, turnColor?: 1 | 2): void {
    this.enabled = on;
    if (turnColor) this.turnColor = turnColor;
    this.el.classList.toggle('waiting', !on);
    this.renderGhost();
    this.updateLabels();
  }

  /** Reset to a position without animation. */
  setPosition(moves: number[]): void {
    this.board = Array.from({ length: WIDTH }, () => Array<Cell>(HEIGHT).fill(0));
    this.discs.innerHTML = '';
    this.winCells = [];
    this.el.querySelector('.sweep')!.classList.remove('on');
    this.lastMove = null;
    moves.forEach((c, i) => {
      const r = this.board[c].indexOf(0);
      const p = (i % 2 === 0 ? 1 : 2) as 1 | 2;
      this.board[c][r] = p;
      this.addDisc(c, r, p, false);
      this.lastMove = [c, r];
    });
    this.markLast();
    this.renderAscii();
    this.updateLabels();
    this.showHints(null);
  }

  private addDisc(c: number, r: number, p: 1 | 2, animate: boolean): HTMLElement {
    const d = document.createElement('div');
    d.className = `disc p${p}`;
    d.dataset.cell = `${c},${r}`;
    this.place(d, c, r);
    this.discs.append(d);
    if (animate && !prefersReducedMotion() && currentTheme() !== 'terminal') {
      const fall = HEIGHT - r + 0.6;
      const dur = 140 + Math.sqrt(fall) * 120;
      d.animate(
        [
          { transform: `translateY(${-fall * 100}%)`, easing: 'cubic-bezier(0.55, 0, 1, 0.45)' },
          { transform: 'translateY(0) scale(1.12, 0.84)', offset: 0.72, easing: 'ease-out' },
          { transform: 'translateY(-9%) scale(0.95, 1.06)', offset: 0.86, easing: 'ease-in' },
          { transform: 'translateY(0) scale(1, 1)' },
        ],
        { duration: dur + 160 },
      );
    }
    return d;
  }

  /** Animate a move and resolve when the disc has landed. */
  drop(c: number, p: 1 | 2): Promise<number> {
    const r = this.board[c].indexOf(0);
    if (r < 0) return Promise.resolve(-1);
    this.board[c][r] = p;
    this.addDisc(c, r, p, true);
    this.lastMove = [c, r];
    this.markLast();
    this.renderAscii();
    this.updateLabels();
    this.showHints(null);
    const fall = HEIGHT - r + 0.6;
    const t = prefersReducedMotion() || currentTheme() === 'terminal' ? 0 : 140 + Math.sqrt(fall) * 120;
    return new Promise((res) =>
      setTimeout(() => {
        clack(r);
        res(r);
      }, t * 0.72),
    ).then(() => r);
  }

  private markLast(): void {
    this.discs.querySelectorAll('.last').forEach((d) => d.classList.remove('last'));
    if (this.lastMove) this.discs.querySelector(`[data-cell="${this.lastMove.join(',')}"]`)?.classList.add('last');
  }

  showWin(cells: [number, number][]): void {
    this.winCells = cells;
    for (const [c, r] of cells) this.discs.querySelector(`[data-cell="${c},${r}"]`)?.classList.add('win');
    const sorted = [...cells].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const [a, b] = [sorted[0], sorted[sorted.length - 1]];
    const sweep = this.el.querySelector<HTMLElement>('.sweep')!;
    const rect = this.el.querySelector('.board')!.getBoundingClientRect();
    const cw = rect.width / WIDTH;
    const ch = rect.height / HEIGHT;
    const x1 = (a[0] + 0.5) * cw;
    const y1 = rect.height - (a[1] + 0.5) * ch;
    const x2 = (b[0] + 0.5) * cw;
    const y2 = rect.height - (b[1] + 0.5) * ch;
    sweep.style.left = `${x1}px`;
    sweep.style.top = `${y1}px`;
    sweep.style.width = `${Math.hypot(x2 - x1, y2 - y1)}px`;
    sweep.style.transform = `rotate(${Math.atan2(y2 - y1, x2 - x1)}rad)`;
    sweep.classList.remove('on');
    void sweep.offsetWidth;
    sweep.classList.add('on');
    this.renderAscii();
  }

  /** Solver hints above each column. */
  showHints(scores: Scores | null, stones = 0): void {
    if (!scores) {
      this.hintRow.innerHTML = '';
      return;
    }
    this.hintRow.innerHTML = scores
      .map((s) => {
        const cls = s === null ? 'full' : s === undefined ? 'unknown' : s > 0 ? 'win' : s < 0 ? 'lose' : 'draw';
        return `<span class="hint ${cls}">${describe(s, stones)}</span>`;
      })
      .join('');
  }

  private updateLabels(): void {
    this.cols.forEach((b, c) => {
      const free = this.board[c].filter((x) => x === 0).length;
      b.setAttribute('aria-label', `Column ${c + 1}, ${free ? `${free} free` : 'full'}`);
      b.disabled = !this.enabled || free === 0;
      b.tabIndex = this.enabled && free ? 0 : -1;
    });
  }

  focusColumn(c: number): void {
    this.cols[Math.max(0, Math.min(WIDTH - 1, c))]?.focus();
  }

  get hoverColumn(): number {
    return this.hover;
  }

  private renderAscii(): void {
    const sym = (v: Cell, c: number, r: number) => {
      const won = this.winCells.some(([a, b]) => a === c && b === r);
      if (v === 1) return won ? '@' : 'X';
      if (v === 2) return won ? '#' : 'O';
      return '.';
    };
    let s = '  ' + [...Array(WIDTH).keys()].map((c) => (c === this.hover && this.enabled ? 'v' : String(c + 1))).join(' ') + '\n';
    for (let r = HEIGHT - 1; r >= 0; r--) s += ' |' + this.board.map((col, c) => sym(col[r], c, r)).join(' ') + '|\n';
    s += ' +' + '-'.repeat(WIDTH * 2 - 1) + '+';
    this.ascii.textContent = s;
  }
}

function clack(row: number): void {
  const theme = currentTheme();
  if (theme === 'wood') {
    tone({ freq: 180 + row * 12, dur: 0.09, type: 'triangle', gain: 0.35 });
    noise({ dur: 0.05, gain: 0.25, freq: 900, q: 2 });
  } else if (theme === 'terminal') {
    tone({ freq: 880 + row * 40, dur: 0.04, type: 'square', gain: 0.06 });
  } else {
    noise({ dur: 0.06, gain: 0.4, freq: 2600 - row * 140, q: 3 });
    tone({ freq: 420 + row * 35 + Math.random() * 20, dur: 0.08, type: 'triangle', gain: 0.18 });
  }
}

export function confetti(): void {
  if (prefersReducedMotion()) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  c.width = innerWidth;
  c.height = innerHeight;
  document.body.append(c);
  const g = c.getContext('2d')!;
  const css = getComputedStyle(document.documentElement);
  const colors = [css.getPropertyValue('--p1'), css.getPropertyValue('--p2'), css.getPropertyValue('--accent'), '#ffffff'];
  const parts = Array.from({ length: 160 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 200,
    y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 14,
    vy: -Math.random() * 16 - 4,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    col: colors[Math.floor(Math.random() * colors.length)],
  }));
  const t0 = performance.now();
  const step = (now: number) => {
    g.clearRect(0, 0, c.width, c.height);
    for (const p of parts) {
      p.vy += 0.45;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.r);
      g.fillStyle = p.col;
      g.fillRect(-5, -3, 10, 6);
      g.restore();
    }
    if (now - t0 < 2600) requestAnimationFrame(step);
    else c.remove();
  };
  requestAnimationFrame(step);
}
