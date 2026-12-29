// Local stats + ELO vs bots. Everything lives in localStorage (shared with the arcade hub).
import { store, reportProgress, todayKey } from './kit/kit';
import type { BotId } from './engine/protocol';

export interface GameRecord {
  at: number;
  mode: 'bot' | 'local' | 'online' | 'daily';
  bot?: BotId;
  color: 1 | 2; // which side the player had (1 moves first)
  result: 'win' | 'loss' | 'draw';
  moves: number[];
  accuracy?: number;
  elo?: number;
}

export const BOTS: Record<BotId, { name: string; rating: number; avatar: string; line: string; win: string; lose: string; blurb: string }> = {
  rookie: { name: 'Rookie', rating: 800, avatar: '🐣', blurb: 'Plays anything that doesn’t lose on the spot. Mostly.', line: 'Is it the one with the four in a row?', win: 'Wait, I won? I won!', lose: 'Good game! I was mostly guessing.' },
  club: { name: 'Club Player', rating: 1200, avatar: '♟️', blurb: 'Looks four moves ahead. Sometimes gets distracted.', line: 'I play every Thursday at the community centre.', win: 'Centre column. Always the centre column.', lose: 'Hm. I should have seen that diagonal.' },
  expert: { name: 'Expert', rating: 1550, avatar: '🦉', blurb: 'Seven moves deep, no mercy, no randomness.', line: 'I’ve already counted every threat on the board.', win: 'Zugzwang. Look it up.', lose: 'Impressive. Few find that line.' },
  grandmaster: { name: 'Grandmaster', rating: 2100, avatar: '🧠', blurb: 'Plays perfectly from the first move. Your only chance is to start in the centre and make no mistake.', line: 'Connect 4 was solved in 1988. I’ve read the proof.', win: 'Perfect play leaves nothing to chance.', lose: 'You beat a solver. Screenshot this.' },
};

export const records = (): GameRecord[] => store.get<GameRecord[]>('c4:games', []);

export function elo(): number {
  return store.get<number>('c4:elo', 1000);
}

export function recordGame(rec: GameRecord): GameRecord {
  if (rec.mode === 'bot' && rec.bot) {
    const r = elo();
    const opp = BOTS[rec.bot].rating;
    const expected = 1 / (1 + 10 ** ((opp - r) / 400));
    const score = rec.result === 'win' ? 1 : rec.result === 'draw' ? 0.5 : 0;
    rec.elo = Math.round(r + 32 * (score - expected));
    store.set('c4:elo', rec.elo);
  }
  const all = records();
  all.push(rec);
  store.set('c4:games', all.slice(-500));
  const s = summary();
  reportProgress('connect4', { played: all.length, best: `ELO ${elo()} · ${s.wins} wins` });
  return rec;
}

export function summary() {
  const all = records();
  const wins = all.filter((g) => g.result === 'win').length;
  const losses = all.filter((g) => g.result === 'loss').length;
  const draws = all.filter((g) => g.result === 'draw').length;
  let streak = 0;
  let best = 0;
  for (const g of all) {
    streak = g.result === 'win' ? streak + 1 : 0;
    best = Math.max(best, streak);
  }
  const rate = (f: (g: GameRecord) => boolean) => {
    const sub = all.filter(f);
    return { n: sub.length, w: sub.filter((g) => g.result === 'win').length };
  };
  const acc = all.filter((g) => typeof g.accuracy === 'number');
  return {
    games: all.length,
    wins,
    losses,
    draws,
    bestStreak: best,
    asFirst: rate((g) => g.color === 1 && g.mode !== 'daily'),
    asSecond: rate((g) => g.color === 2 && g.mode !== 'daily'),
    byBot: Object.fromEntries((Object.keys(BOTS) as BotId[]).map((b) => [b, rate((g) => g.bot === b)])),
    avgAccuracy: acc.length ? acc.reduce((s, g) => s + (g.accuracy ?? 0), 0) / acc.length : null,
    eloHistory: all.filter((g) => typeof g.elo === 'number').map((g) => ({ at: g.at, elo: g.elo! })),
  };
}

// ---------------------------------------------------------------- daily puzzle progress
export interface DailyState {
  dateKey: string;
  tries: number;
  solved: boolean;
}

export function dailyState(dateKey = todayKey()): DailyState {
  const s = store.get<DailyState | null>('c4:daily', null);
  return s && s.dateKey === dateKey ? s : { dateKey, tries: 0, solved: false };
}

export function saveDaily(s: DailyState): void {
  store.set('c4:daily', s);
  if (s.solved) {
    const hist = store.get<string[]>('c4:daily-history', []);
    if (!hist.includes(s.dateKey)) hist.push(s.dateKey);
    store.set('c4:daily-history', hist);
    reportProgress('connect4', { dailyDone: s.dateKey, streak: dailyStreak() });
  }
}

export function dailyStreak(): number {
  const hist = new Set(store.get<string[]>('c4:daily-history', []));
  let n = 0;
  const d = new Date();
  if (!hist.has(todayKey(d))) d.setDate(d.getDate() - 1);
  while (hist.has(todayKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
