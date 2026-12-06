# Connect 4 Online

![Practice mode with solver hints](docs/screenshot.png)

**Play:** https://krish2248.github.io/connect4-online/

Connect 4 in the browser with bots that have personalities, a perfect-play solver, a daily puzzle and online games with a friend. Everything except the optional server runs client-side, so it works on any static host.

## Features
- **Bots**: Rookie (random but never hands you a win on the spot), Club Player (depth-4 minimax, 12 % random), Expert (depth-7 minimax), Grandmaster (deep minimax in the opening, then exact perfect play once the position is solvable in the browser).
- **Solver** (`src/engine/solver.ts`): negamax + alpha-beta + transposition table + threat-based move ordering + null-window search, after Pascal Pons; per-column bitboards in a Web Worker. Practice mode shows “win in N / draw / lose in N” per column, or “?” when a position is too deep to solve within ~2 s (typical in the first few moves; the empty board uses the known 1988 result).
- **Daily puzzle**: generated from the date, verified by the solver to have exactly one winning first move and a forced win in 2–4; streak counter; Wordle-style emoji share.
- **Post-game analysis**: every move graded best / good / mistake / blunder against the solver, with accuracy % for both players; click any move to see all options.
- **Online**: peer-to-peer room links (WebRTC), rematch with alternating first move, emotes. With `VITE_SERVER_URL` set it uses the Node server instead (rooms, spectators, server-side turn timer, tournaments, chat, ELO).
- Gravity drop with squash-and-stretch, ghost disc, winning-line sweep, confetti for wins against Expert/Grandmaster/online; synthesized sounds (pitch varies by row, wood knock on the wooden board).
- 10 themes: Classic, Midnight Blue, Forest, Sunset, Daylight, Wooden Board, Neon Arcade (glow + scanlines), Paper, Light, Terminal (ASCII board).
- Keyboard 1–7 or ←/→ + Enter; stats page with win rate by colour and opponent, average accuracy, streaks and a rating chart.

## Run
```bash
npm install
npm run dev            # client only (bots, puzzle, P2P online)
npm test               # rules, bitboard vs 2D rules, solver vs brute force on 150 positions, bots
npm --prefix server install && npm --prefix server test   # 6 WebSocket server tests
npm run build && npm start                                 # server + built client on :3000
```

## Deploy the server (optional, always-on)
`Dockerfile`, `fly.toml` (min 1 machine, no sleeping) and `railway.json` are ready; health check at `/healthz`; `PORT` from env; works behind TLS proxies (wss). Then set the repo variable `VITE_SERVER_URL=wss://…` and re-run the Pages workflow.

## Portal builds
`VITE_PORTAL=crazygames` or `VITE_PORTAL=gamedistribution` (+ `VITE_GD_GAME_ID`) swaps in the portal SDK; midgame ads only between games, rewarded ad only for the daily-puzzle hint.

MIT licence. The name is just Connect 4 — there is no LLM in this project.
