# CONTEXT — Connect 4 Online (repo: connect4-online, formerly Connect4-nemotron-ultra-)

## What this is
Browser Connect 4: bots with personalities, perfect-play solver, daily puzzle, analysis, P2P + server online play.
Live: https://krish2248.github.io/connect4-online/

## History
- 2026-08: vanilla JS client + Node `ws` server (rooms, server-side timer, reconnect, spectators, tournaments, chat, ELO), minimax bot (easy/medium/hard), 6 themes. Deployed on Render free tier — which slept/broke, so nothing worked for users. Bot mode also ran through the server. README claimed 34 automated checks; none were committed. Name suggested an LLM ("nemotron") — there was none.
- 2026-12-06 rebuild (brief 01):
  - Client rewritten in Vite + TypeScript; everything playable with no server (bots, solver, puzzle, P2P online).
  - Engine: per-column bitboards (JS bitwise is 32-bit, so 7 small ints instead of one 49-bit board), Pons-style solver with node budget; verified against brute force on 150 random late positions. Bug found by tests: solver mutated the caller's position when the budget ran out → now searches on a clone.
  - Server kept; fixed: multiplayer rematch never restarted when both players asked; static file path traversal; added /healthz, serves `dist/`, exported for tests; 6 node:test WebSocket tests.
  - Deleted SESSION.md (claimed "LIVE ON RENDER").
  - Repo renamed to connect4-online.
- 2026-12-14: themes cut to four (Classic, Dark, Midnight Blue, Daylight) at Krish's request. Removed Forest, Sunset, Wooden Board and the shared hub themes (Light, Neon Arcade, Paper, Terminal ASCII). Dark matches 2048-Dark: near-black, white vs jade-green discs. `mountHubBar({ hubThemes: false })` hides hub themes; a saved removed theme falls back to Classic.
- 2026-12-14 (later): Midnight Blue removed too; Dark is now the default (first-visit theme and fallback for removed themes).

## Architecture
- `src/engine/position.ts` bitboard + 2D rules; `solver.ts`; `game.ts` (UI model + heuristic minimax ported from server/ai.js); `worker.ts` (analysis, bots, daily puzzle, review) + `protocol.ts` (typed worker client).
- `src/board.ts` board view (drop animation, ghost, win sweep, confetti).
- `src/net/online.ts` P2P (PeerJS) or server transport; `src/stats.ts` local stats/ELO/daily streak; `src/portal.ts` portal SDK adapters; `src/kit/` arcade kit.
- Solver speed ≈ 1.2M nodes/s in Chromium: most positions from ~8–12 stones solve in < 2 s; earlier ones show "?".

## Open items / needs Krish
- Deploy server (Fly/Railway account) → set VITE_SERVER_URL repo variable.
- Supabase accounts + global leaderboards (brief M5) not built yet: needs a Supabase project. Plan: profiles, games (moves string), daily_results with RLS; validate daily results by replaying moves server-side.
- Opening book (precompute positions ≤ 8 stones offline with a native solver) would make Grandmaster perfect from move 1 and remove "?" hints.
- Portal submission checklist: (1) build with VITE_PORTAL=crazygames, zip `dist/`; (2) assets in `docs/portal/` (512×384 cover, three 1920×1080 screenshots); (3) description: "Connect 4 with bots from beginner to perfect-play, a daily puzzle and post-game analysis."; controls: "Click/tap a column or press 1–7. ←/→ + Enter also work."; (4) submit on CrazyGames developer portal and GameDistribution by hand.
