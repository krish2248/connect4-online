import './kit/arcade.css';
import './styles.css';
import { mountHubBar, initTheme, sfx, toast, todayKey, ads, store, prefersReducedMotion } from './kit/kit';
import { BoardView, confetti } from './board';
import { Game } from './engine/game';
import { Engine, type BotId, type Review, type Puzzle } from './engine/protocol';
import { describe as describeScore, movesToEnd } from './engine/solver';
import { BOTS, recordGame, summary, elo, dailyState, saveDaily, dailyStreak, records } from './stats';
import { SERVER_URL, peerSession, serverSession, type OnlineSession } from './net/online';
import { initPortal } from './portal';

void initPortal().catch(() => {});

const GAME_ID = 'connect4';
initTheme(GAME_ID, 'classic');
const app = document.getElementById('app')!;
const view = document.getElementById('view')!;
const engine = new Engine();
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const playerName = () => store.get<string>('c4:name', 'Player');

mountHubBar(app, {
  gameId: GAME_ID,
  title: 'Connect 4',
  extraThemes: [
    { id: 'classic', label: 'Classic' },
    { id: 'midnight', label: 'Midnight Blue' },
    { id: 'forest', label: 'Forest' },
    { id: 'sunset', label: 'Sunset' },
    { id: 'daylight', label: 'Daylight' },
    { id: 'wood', label: 'Wooden Board' },
  ],
});
document.querySelector<HTMLSelectElement>('#hub-theme')?.querySelectorAll('option').forEach((o) => {
  if (o.value === 'neon') o.textContent = 'Neon Arcade';
  if (o.value === 'terminal') o.textContent = 'Terminal (ASCII)';
});

let cleanup: (() => void) | null = null;
let keyCleanup: (() => void) | null = null;

// ================================================================ home
function home(): void {
  const s = summary();
  const daily = dailyState();
  const streak = dailyStreak();
  document.title = 'Connect 4 — perfect-play solver, daily puzzle, play online';
  view.innerHTML = `
  <section class="hero">
    <div class="hero-text">
      <p class="kicker">Connect 4 · free · no sign-up</p>
      <h1>Four in a row.<br><span>Solved.</span></h1>
      <p class="lede">Play bots with real personalities, a friend across the table or across the world, and a daily puzzle checked by a perfect-play solver. After every game, see exactly where it was won and lost.</p>
      <div class="row">
        <a class="btn btn-primary" href="#/bot/club">Play vs Club Player</a>
        <a class="btn" href="#/online">Play a friend online</a>
      </div>
    </div>
    <a class="daily-card card" href="#/daily">
      <span class="daily-kicker">Daily puzzle · ${todayKey()}</span>
      <b>${daily.solved ? 'Solved ✓' : 'Win in N — can you find it?'}</b>
      <span class="streak" title="Daily streak">${streak ? `🔥 ${streak}-day streak` : 'Start a streak today'}</span>
    </a>
  </section>
  <section class="section">
    <h2>Pick an opponent</h2>
    <div class="bots">${(Object.keys(BOTS) as BotId[])
      .map((id) => {
        const b = BOTS[id];
        const r = s.byBot[id];
        return `<a class="bot-card card" href="#/bot/${id}">
          <span class="avatar" aria-hidden="true">${b.avatar}</span>
          <b>${b.name}</b><span class="rating tabular">~${b.rating}</span>
          <p>${b.blurb}</p>
          <q>${b.line}</q>
          ${r.n ? `<span class="record tabular">You: ${r.w}/${r.n} won</span>` : ''}
        </a>`;
      })
      .join('')}</div>
  </section>
  <section class="section modes">
    <a class="mode card" href="#/local"><b>Pass &amp; play</b><span>Two players, one screen.</span></a>
    <a class="mode card" href="#/online"><b>Online</b><span>Send a link, play a friend. ${SERVER_URL ? 'Quick rooms + spectators.' : 'Direct peer-to-peer.'}</span></a>
    <a class="mode card" href="#/practice"><b>Practice with the solver</b><span>See “win in 5 / draw / lose in 3” for every column.</span></a>
    <a class="mode card" href="#/stats"><b>Your stats</b><span class="tabular">${s.games} games · ELO ${elo()}</span></a>
  </section>
  <article class="section article">
    <h2>How to play — and how to win</h2>
    <p>Players take turns dropping discs into a 7-column, 6-row grid. The first to line up four — across, down or diagonally — wins. If the grid fills with no four, it's a draw.</p>
    <h3>Connect 4 is solved</h3>
    <p>In 1988 James D. Allen and Victor Allis independently proved that the first player can force a win by starting in the centre column. Start anywhere else and perfect play by the second player draws or wins. This site's Grandmaster and practice hints use a solver in the style of Pascal Pons' — negamax with alpha-beta pruning, a transposition table and move ordering — running in your browser.</p>
    <h3>Three ideas that win games</h3>
    <ul>
      <li><b>Own the centre.</b> The middle column is part of more possible fours than any other; discs there do double duty.</li>
      <li><b>Odd and even threats.</b> If you move first, threats on odd rows (1, 3, 5 counting from the bottom) tend to come true at the end of the game; the second player wants even rows. Count before you commit.</li>
      <li><b>Don't fill under their threat.</b> If your opponent has three in a row with an empty gap above a column, playing directly below that gap hands them the win. The solver's red “lose in 1” hint is almost always this.</li>
    </ul>
  </article>`;
}

// ================================================================ shared game screen
interface PlayOpts {
  mode: 'bot' | 'local' | 'practice' | 'online' | 'daily';
  bot?: BotId;
  me?: 1 | 2; // the side the human plays (bot/online/daily)
  start?: number[];
}

function gameScreen(opts: PlayOpts) {
  view.innerHTML = `
  <section class="play">
    <aside class="side">
      <div class="players"></div>
      <p class="status" aria-live="polite"></p>
      <div class="actions row"></div>
      <div class="extra"></div>
    </aside>
    <div class="board-host"></div>
  </section>
  <section class="review" hidden></section>`;
  const statusEl = view.querySelector<HTMLElement>('.status')!;
  const actions = view.querySelector<HTMLElement>('.actions')!;
  const extra = view.querySelector<HTMLElement>('.extra')!;
  const players = view.querySelector<HTMLElement>('.players')!;
  let game = Game.from(opts.start ?? []);
  let busy = false;
  let hints = opts.mode === 'practice';
  const board = new BoardView(view.querySelector('.board-host')!, { onColumn: (c) => void human(c) });
  board.setPosition(game.moves);

  const names = (): [string, string] => {
    if (opts.mode === 'bot') {
      const b = BOTS[opts.bot!];
      return opts.me === 1 ? ['You', `${b.avatar} ${b.name}`] : [`${b.avatar} ${b.name}`, 'You'];
    }
    if (opts.mode === 'online') return opts.me === 1 ? ['You', 'Friend'] : ['Friend', 'You'];
    if (opts.mode === 'daily') return opts.me === 1 ? ['You', 'Solver'] : ['Solver', 'You'];
    return ['Player 1', 'Player 2'];
  };
  const renderPlayers = () => {
    const [a, b] = names();
    players.innerHTML = [a, b]
      .map((n, i) => `<div class="pl ${game.turn === i + 1 && !game.over ? 'active' : ''}"><i class="chip-disc p${i + 1}"></i><span>${esc(n)}</span>${i === 0 ? '<small>moves first</small>' : ''}</div>`)
      .join('');
  };
  const myTurn = () => !game.over && (opts.mode === 'local' || opts.mode === 'practice' || game.turn === opts.me);

  const refresh = async () => {
    renderPlayers();
    board.setEnabled(myTurn() && !busy, game.turn);
    if (hints && !game.over && myTurn()) {
      board.showHints(Array(7).fill(undefined), game.moves.length);
      const at = game.moves.length;
      const scores = await engine.analyse(game.moves, 1_500_000);
      if (game.moves.length === at) board.showHints(scores, at);
    }
  };

  async function applyMove(c: number): Promise<boolean> {
    if (!game.canPlay(c)) return false;
    const p = game.turn;
    game.play(c);
    await board.drop(c, p);
    return true;
  }

  async function human(c: number) {
    if (busy || !myTurn() || !game.canPlay(c)) {
      if (!game.over && !myTurn()) sfx.error();
      return;
    }
    busy = true;
    board.setEnabled(false);
    if (opts.mode === 'online') online?.move(c);
    await applyMove(c);
    busy = false;
    hooks.afterHumanMove?.(c);
    if (game.over) return finish();
    await refresh();
    if (opts.mode === 'bot') await botTurn();
  }

  async function botTurn() {
    if (game.over || game.turn === opts.me) return;
    busy = true;
    board.setEnabled(false);
    statusEl.textContent = `${BOTS[opts.bot!].name} is thinking…`;
    view.querySelector('.play')!.classList.add('thinking');
    const t0 = performance.now();
    const col = await engine.bot(game.moves, opts.bot!);
    await wait(Math.max(0, 450 - (performance.now() - t0)));
    view.querySelector('.play')!.classList.remove('thinking');
    await applyMove(col);
    busy = false;
    statusEl.textContent = '';
    if (game.over) return finish();
    await refresh();
  }

  const hooks: { afterHumanMove?: (c: number) => void; onFinish?: () => void } = {};
  let online: OnlineSession | null = null;

  function finish() {
    board.setEnabled(false);
    renderPlayers();
    if (game.winLine) board.showWin(game.winLine.cells);
    let result: 'win' | 'loss' | 'draw' = 'draw';
    if (game.winner) result = opts.mode === 'local' || opts.mode === 'practice' ? 'win' : game.winner === opts.me ? 'win' : 'loss';
    const who = game.winner ? names()[game.winner - 1] : '';
    let msg = game.draw ? 'Draw — the board is full.' : opts.mode === 'local' || opts.mode === 'practice' ? `${who} wins!` : result === 'win' ? 'You win!' : `${who} wins.`;
    if (opts.mode === 'bot') msg += ` <q>${result === 'win' ? BOTS[opts.bot!].lose : result === 'loss' ? BOTS[opts.bot!].win : 'A draw. Respect.'}</q>`;
    statusEl.innerHTML = msg;
    if (result === 'win') {
      sfx.win();
      if ((opts.bot === 'expert' || opts.bot === 'grandmaster' || opts.mode === 'online') && game.winner === opts.me) confetti();
    } else if (result === 'loss') sfx.lose();
    else sfx.draw();
    hooks.onFinish?.();
    if (opts.mode === 'daily') return;
    const rec = opts.mode === 'bot' || opts.mode === 'online' ? recordGame({ at: Date.now(), mode: opts.mode, bot: opts.bot, color: opts.me!, result, moves: [...game.moves] }) : null;
    actions.innerHTML = `${opts.mode === 'online' ? '<button class="btn btn-primary" data-a="rematch">Rematch</button>' : '<button class="btn btn-primary" data-a="again">Play again</button>'}
      <button class="btn" data-a="review">Analyse game</button><a class="btn btn-ghost" href="#/">Home</a>`;
    if (rec?.elo) extra.innerHTML = `<p class="muted tabular">Your rating vs bots: ${rec.elo}</p>`;
    actions.querySelector<HTMLElement>('.btn')?.focus();
    actions.onclick = async (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
      if (a === 'again') {
        await ads.showMidgame(); // portal builds only: between games, never during
        if (opts.mode === 'bot') location.hash = `#/bot/${opts.bot}?first=${opts.me === 1 ? 2 : 1}&n=${Date.now()}`;
        else void route();
      }
      if (a === 'rematch') {
        online?.rematch();
        statusEl.textContent = 'Rematch requested…';
      }
      if (a === 'review') void showReview(game.moves, opts, rec, board);
    };
  }

  function start(moves: number[] = []) {
    game = Game.from(moves);
    board.setPosition(moves);
    statusEl.textContent = '';
    view.querySelector<HTMLElement>('.review')!.hidden = true;
    void refresh();
  }

  // keyboard: 1–7 drop, ←/→ choose, Enter/Space drop
  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || document.querySelector('.modal-backdrop')) return;
    if (/^[1-7]$/.test(e.key)) {
      e.preventDefault();
      void human(Number(e.key) - 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const cur = board.hoverColumn >= 0 ? board.hoverColumn : 3;
      board.focusColumn(cur + (e.key === 'ArrowLeft' ? -1 : 1));
    }
  };
  keyCleanup?.();
  window.addEventListener('keydown', onKey);
  keyCleanup = () => window.removeEventListener('keydown', onKey);

  return {
    game: () => game,
    board,
    statusEl,
    actions,
    extra,
    hooks,
    start,
    refresh,
    botTurn,
    applyMove,
    setOnline: (s: OnlineSession) => (online = s),
    remoteMove: async (c: number) => {
      if (game.over || game.turn === opts.me) return; // ignore out-of-turn messages
      if (!(await applyMove(c))) return;
      if (game.over) finish();
      else await refresh();
    },
    setHints: (on: boolean) => {
      hints = on;
      if (!on) board.showHints(null);
      void refresh();
    },
    undo: async () => {
      if (busy || !game.moves.length) return;
      const moves = game.moves.slice(0, -1);
      start(moves);
    },
  };
}

// ================================================================ modes
function botGame(id: BotId, params: URLSearchParams) {
  const me = (Number(params.get('first') ?? 1) === 2 ? 2 : 1) as 1 | 2;
  document.title = `Connect 4 vs ${BOTS[id].name}`;
  const g = gameScreen({ mode: 'bot', bot: id, me });
  g.actions.innerHTML = `<button class="btn" data-a="swap">${me === 1 ? 'Let the bot start' : 'I want to start'}</button><a class="btn btn-ghost" href="#/">Change opponent</a>`;
  g.actions.onclick = (e) => {
    if ((e.target as HTMLElement).closest('[data-a="swap"]')) location.hash = `#/bot/${id}?first=${me === 1 ? 2 : 1}`;
  };
  g.extra.innerHTML = `<p class="bot-quote"><span>${BOTS[id].avatar}</span> “${BOTS[id].line}”</p>`;
  g.start();
  if (me === 2) void g.botTurn();
}

function localGame() {
  document.title = 'Connect 4 — pass & play';
  const g = gameScreen({ mode: 'local' });
  g.actions.innerHTML = `<button class="btn" data-a="undo">Undo</button><button class="btn" data-a="new">New game</button>`;
  g.actions.onclick = (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'undo') void g.undo();
    if (a === 'new') g.start();
  };
  g.start();
}

function practice() {
  document.title = 'Connect 4 solver — practice with perfect-play hints';
  const g = gameScreen({ mode: 'practice' });
  g.actions.innerHTML = `<label class="switch"><input type="checkbox" checked data-a="hints"> Show solver hints</label><button class="btn" data-a="undo">Undo</button><button class="btn" data-a="new">Clear board</button>`;
  g.extra.innerHTML = `<p class="muted">Each column shows what happens with perfect play from both sides after you drop there. “?” means the position is too deep to solve in your browser within a couple of seconds — that's common in the first few moves.</p>`;
  g.actions.onchange = (e) => g.setHints((e.target as HTMLInputElement).checked);
  g.actions.onclick = (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'undo') void g.undo();
    if (a === 'new') g.start();
  };
  g.start();
}

async function daily() {
  document.title = `Connect 4 daily puzzle — ${todayKey()}`;
  const dateKey = todayKey();
  view.innerHTML = '<p class="loading">Generating today\'s puzzle and checking it with the solver…</p>';
  const puzzle = await engine.daily(dateKey);
  const me = (puzzle.moves.length % 2 === 0 ? 1 : 2) as 1 | 2;
  const g = gameScreen({ mode: 'daily', me, start: puzzle.moves });
  let state = dailyState(dateKey);
  let myMoves = 0;
  let failed = false;
  const intro = () => {
    g.statusEl.innerHTML = `<b>You to move — win in ${puzzle.winIn}.</b> Only one first move works. The solver defends perfectly.`;
  };
  const render = () => {
    g.actions.innerHTML = `<button class="btn" data-a="reset">Restart puzzle</button>${!state.solved ? '<button class="btn" data-a="hint">Show me a hint</button>' : ''}${state.solved ? '<button class="btn btn-primary" data-a="share">Share result</button>' : ''}`;
    g.extra.innerHTML = `<p class="muted tabular">Tries: ${state.tries} · Streak: 🔥 ${dailyStreak()}</p>`;
  };
  g.actions.onclick = async (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'reset') reset();
    if (a === 'hint') {
      if (await ads.showRewarded()) {
        g.board.focusColumn(puzzle.solution);
        toast(`Hint: the first move is in column ${puzzle.solution + 1}.`, 4000);
      }
    }
    if (a === 'share') share(puzzle, state.tries);
  };
  const reset = () => {
    myMoves = 0;
    failed = false;
    g.start(puzzle.moves);
    intro();
    render();
  };
  g.hooks.afterHumanMove = async () => {
    myMoves++;
    const game = g.game();
    if (game.over) return;
    // still winning, and fast enough?
    const scores = await engine.analyse(game.moves, 600_000);
    const defend = scores.map((s, c) => ({ s, c })).filter((x) => typeof x.s === 'number') as { s: number; c: number }[];
    const best = defend.sort((a, b) => b.s - a.s)[0];
    const myScore = best ? -best.s : 0;
    const left = myScore > 0 ? movesToEnd(myScore, game.moves.length + 1) : Infinity;
    if (myScore <= 0 || myMoves + left > puzzle.winIn) {
      failed = true;
      state.tries++;
      saveDaily(state);
      g.statusEl.innerHTML = `Not quite — that lets the solver ${myScore < 0 ? 'win' : 'escape'}. Try again.`;
      sfx.error();
      render();
      await wait(1600);
      reset();
      return;
    }
    await wait(350);
    await g.applyMove(best.c);
    await g.refresh();
  };
  g.hooks.onFinish = () => {
    if (failed) return;
    const game = g.game();
    if (game.winner === me) {
      state.tries++;
      state.solved = true;
      saveDaily(state);
      g.statusEl.innerHTML = `<b>Solved!</b> Win in ${puzzle.winIn}, ${state.tries === 1 ? 'first try' : `${state.tries} tries`}. Come back tomorrow for a new one.`;
      confetti();
      render();
    }
  };
  reset();
}

function share(p: Puzzle, tries: number) {
  const g = Game.from(p.moves);
  const em = (v: number) => (v === 1 ? '🔴' : v === 2 ? '🟡' : '⚪');
  let grid = '';
  for (let r = 5; r >= 0; r--) grid += g.board.map((col) => em(col[r])).join('') + '\n';
  const text = `Connect 4 Daily ${p.dateKey}\nWin in ${p.winIn} — solved in ${tries} ${tries === 1 ? 'try' : 'tries'} 🔥${dailyStreak()}\n${grid}${location.origin}${location.pathname}#/daily`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) void navigator.share({ text }).catch(() => {});
  else void navigator.clipboard.writeText(text).then(() => toast('Result copied — paste it anywhere'));
}

async function onlineGame(params: URLSearchParams) {
  document.title = 'Connect 4 online — play a friend';
  const code = params.get('room');
  view.innerHTML = `
  <section class="section online-lobby card">
    <h1>Play a friend</h1>
    <label class="field">Your name <input id="nm" maxlength="20" value="${esc(playerName())}"></label>
    <div class="row"><button class="btn btn-primary" id="create">Create a game</button></div>
    <form class="row" id="join"><label class="field">Or join with a code <input id="code" maxlength="6" placeholder="ABCDE" autocapitalize="characters" value="${esc(code ?? '')}"></label><button class="btn">Join</button></form>
    <div id="share" hidden><p>Send this link to your friend — the game starts when they open it:</p><div class="row"><input id="link" readonly><button class="btn btn-sm" id="copy">Copy</button></div></div>
    <p class="muted">${SERVER_URL ? 'Connected via the game server.' : 'Peer-to-peer: your browsers connect directly; no account, nothing stored.'}</p>
  </section>`;
  const go = async (mode: 'create' | 'join', c: string | null) => {
    const name = (view.querySelector<HTMLInputElement>('#nm')?.value || 'Player').slice(0, 20);
    store.set('c4:name', name);
    let g: ReturnType<typeof gameScreen> | null = null;
    try {
      const session = await (SERVER_URL ? serverSession : peerSession)(mode, c, name, {
        waiting: (room) => {
          const box = view.querySelector<HTMLElement>('#share');
          if (!box) return;
          box.hidden = false;
          const url = new URL(location.href);
          url.hash = `#/online?room=${room}`;
          view.querySelector<HTMLInputElement>('#link')!.value = url.toString();
          view.querySelector('#copy')!.addEventListener('click', () => void navigator.clipboard.writeText(url.toString()).then(() => toast('Link copied')));
        },
        start: ({ me, rematch, opponent }) => {
          g = gameScreen({ mode: 'online', me });
          g.setOnline(session);
          g.extra.innerHTML = `<div class="emotes">${['👍', 'GG', '😮', '😂', '🔥'].map((x) => `<button class="btn btn-sm" data-emote="${x}">${x}</button>`).join('')}</div><ol class="chat" aria-live="polite"></ol>`;
          g.extra.onclick = (e) => {
            const em = (e.target as HTMLElement).closest<HTMLElement>('[data-emote]')?.dataset.emote;
            if (em) session.chat(em);
          };
          g.start();
          g.statusEl.textContent = `${rematch ? 'Rematch! ' : ''}${me === 1 ? `${opponent || 'Your friend'} is here — you move first.` : `${opponent || 'Your friend'} moves first.`}`;
          sfx.win();
        },
        move: (col) => void g?.remoteMove(col),
        chat: (text, mine) => {
          const list = view.querySelector('.chat');
          if (!list) return toast(text);
          const li = document.createElement('li');
          li.className = mine ? 'mine' : '';
          li.textContent = `${mine ? 'You' : 'Friend'}: ${text}`;
          list.append(li);
          if (!mine) toast(text, 1500);
        },
        opponentLeft: () => {
          toast('Your friend left the game.', 4000);
          if (g) g.statusEl.textContent = 'Your friend disconnected.';
        },
        rematchOffered: () => toast('Your friend wants a rematch — press Rematch.', 4000),
        error: (m) => toast(m, 5000),
      });
      cleanup = () => session.leave();
    } catch (e) {
      toast((e as Error).message, 5000);
    }
  };
  view.querySelector('#create')!.addEventListener('click', () => void go('create', null));
  view.querySelector('#join')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const c = view.querySelector<HTMLInputElement>('#code')!.value.trim();
    if (c.length < 5) return toast('Codes have 5 characters.');
    void go('join', c);
  });
  if (code) void go('join', code);
}

// ================================================================ review
async function showReview(moves: number[], opts: PlayOpts, rec: ReturnType<typeof recordGame> | null, board: BoardView) {
  const box = view.querySelector<HTMLElement>('.review')!;
  box.hidden = false;
  box.innerHTML = `<h2>Game analysis</h2><p class="muted">Checking every move with the solver… <span class="prog tabular">0/${moves.length}</span></p>`;
  box.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  const review: Review = await engine.review(moves, (d, t) => {
    const p = box.querySelector('.prog');
    if (p) p.textContent = `${d}/${t}`;
  });
  const acc = (player: 1 | 2) => {
    const mine = review.plies.filter((_, i) => i % 2 === player - 1 && ['best', 'good', 'mistake', 'blunder'].includes(review.plies[i].tag));
    if (!mine.length) return null;
    return Math.round((100 * mine.filter((p) => p.tag === 'best' || p.tag === 'good').length) / mine.length);
  };
  const a1 = acc(1);
  const a2 = acc(2);
  if (rec && opts.me) {
    rec.accuracy = (opts.me === 1 ? a1 : a2) ?? undefined;
    const all = records();
    const last = all[all.length - 1];
    if (last && last.at === rec.at) {
      last.accuracy = rec.accuracy;
      store.set('c4:games', all);
    }
  }
  const label = { best: 'Best', good: 'Good', mistake: 'Mistake', blunder: 'Blunder', book: 'Opening', unknown: 'Too deep' };
  box.innerHTML = `
    <h2>Game analysis</h2>
    <div class="acc tabular"><div><i class="chip-disc p1"></i> Accuracy ${a1 ?? '–'}${a1 === null ? '' : '%'}</div><div><i class="chip-disc p2"></i> Accuracy ${a2 ?? '–'}${a2 === null ? '' : '%'}</div></div>
    <p class="muted">“Best” keeps the best possible outcome; “Good” keeps the same result (win/draw/loss) but not the fastest; a mistake turns a win into a draw; a blunder throws away the result. Opening moves are too deep to solve live.</p>
    <ol class="timeline">${review.plies
      .map((p, i) => `<li><button class="ply t-${p.tag}" data-i="${i}" title="${label[p.tag]}${typeof p.chosen === 'number' ? ` — ${describeScore(p.chosen, i)}` : ''}"><i class="chip-disc p${(i % 2) + 1}"></i>${i + 1}. col ${p.col + 1}<small>${label[p.tag]}</small></button></li>`)
      .join('')}</ol>`;
  box.querySelector('.timeline')!.addEventListener('click', (e) => {
    const i = Number((e.target as HTMLElement).closest<HTMLElement>('[data-i]')?.dataset.i);
    if (Number.isNaN(i)) return;
    board.setPosition(moves.slice(0, i));
    board.showHints(review.plies[i].scores, i);
    toast(`Before move ${i + 1}: hints show every option`, 2000);
  });
}

// ================================================================ stats
function stats() {
  document.title = 'Connect 4 — your stats';
  const s = summary();
  const pct = (x: { n: number; w: number }) => (x.n ? `${Math.round((100 * x.w) / x.n)}%` : '–');
  const hist = s.eloHistory;
  let chart = '<p class="muted">Play a bot to start your rating history.</p>';
  if (hist.length > 1) {
    const min = Math.min(...hist.map((h) => h.elo)) - 20;
    const max = Math.max(...hist.map((h) => h.elo)) + 20;
    const pts = hist.map((h, i) => `${(i / (hist.length - 1)) * 600},${200 - ((h.elo - min) / (max - min)) * 200}`).join(' ');
    chart = `<svg viewBox="-40 -10 660 230" class="elo-chart" role="img" aria-label="Rating over your last ${hist.length} rated games, from ${hist[0].elo} to ${hist[hist.length - 1].elo}"><text x="-38" y="6" class="ax">${max}</text><text x="-38" y="204" class="ax">${min}</text><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round"/></svg>`;
  }
  view.innerHTML = `
  <section class="section">
    <h1>Your stats</h1>
    <div class="stat-grid tabular">
      <div class="card"><span>Games</span><b>${s.games}</b></div>
      <div class="card"><span>Won / lost / drawn</span><b>${s.wins} / ${s.losses} / ${s.draws}</b></div>
      <div class="card"><span>Rating vs bots</span><b>${elo()}</b></div>
      <div class="card"><span>Best win streak</span><b>${s.bestStreak}</b></div>
      <div class="card"><span>Win rate moving first</span><b>${pct(s.asFirst)}</b><small>${s.asFirst.n} games</small></div>
      <div class="card"><span>Win rate moving second</span><b>${pct(s.asSecond)}</b><small>${s.asSecond.n} games</small></div>
      <div class="card"><span>Average accuracy</span><b>${s.avgAccuracy === null ? '–' : Math.round(s.avgAccuracy) + '%'}</b><small>analysed games only</small></div>
      <div class="card"><span>Daily streak</span><b>🔥 ${dailyStreak()}</b></div>
    </div>
    <h2>By opponent</h2>
    <div class="by-bot">${(Object.keys(BOTS) as BotId[]).map((b) => `<div class="bar-row"><span>${BOTS[b].avatar} ${BOTS[b].name}</span><div class="bar"><i style="width:${s.byBot[b].n ? (100 * s.byBot[b].w) / s.byBot[b].n : 0}%"></i></div><span class="tabular">${pct(s.byBot[b])} of ${s.byBot[b].n}</span></div>`).join('')}</div>
    <h2>Rating over time</h2>
    ${chart}
    <p><button class="btn btn-ghost" id="reset-stats">Reset stats</button></p>
  </section>`;
  view.querySelector('#reset-stats')!.addEventListener('click', () => {
    if (!confirm('Delete all your Connect 4 stats on this device?')) return;
    ['c4:games', 'c4:elo'].forEach((k) => localStorage.removeItem(k));
    stats();
  });
}

// ================================================================ router
async function route(): Promise<void> {
  cleanup?.();
  cleanup = null;
  keyCleanup?.();
  keyCleanup = null;
  document.querySelectorAll('.modal-backdrop').forEach((m) => m.remove());
  const [path, query] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  const bot = path.match(/^\/bot\/(rookie|club|expert|grandmaster)$/);
  if (bot) botGame(bot[1] as BotId, params);
  else if (path === '/local') localGame();
  else if (path === '/practice') practice();
  else if (path === '/daily') await daily();
  else if (path === '/online') await onlineGame(params);
  else if (path === '/stats') stats();
  else home();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => void route());
void route();
