// End-to-end tests of the WebSocket server: room lifecycle, turn order, wins, rematch,
// spectators, illegal moves and the single-player bot.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { server } = require('../server');
const gameLogic = require('../gameLogic');

let url;
const sockets = [];
before(async () => {
  await new Promise((r) => server.listen(0, r));
  url = `ws://localhost:${server.address().port}`;
});
after(() => {
  sockets.forEach((s) => s.terminate());
  server.close();
  setTimeout(() => process.exit(0), 50).unref();
});

function client() {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    sockets.push(ws);
    ws.inbox = [];
    ws.on('message', (d) => ws.inbox.push(JSON.parse(d.toString())));
    ws.on('open', () => resolve(ws));
  });
}
const send = (ws, type, payload = {}) => ws.send(JSON.stringify({ type, payload }));
async function waitFor(ws, type, pred = () => true, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const i = ws.inbox.findIndex((m) => m.type === type && pred(m.payload));
    if (i >= 0) return ws.inbox.splice(i, 1)[0].payload;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`timeout waiting for ${type}`);
}

async function pair() {
  const a = await client();
  const b = await client();
  send(a, 'createRoom', { name: 'test', password: null, playerName: 'A' });
  const { roomId } = await waitFor(a, 'roomCreated');
  send(b, 'joinRoom', { roomId, password: null, playerName: 'B' });
  await waitFor(b, 'roomJoined');
  await waitFor(a, 'gameStart');
  await waitFor(b, 'gameStart');
  await waitFor(a, 'turnChanged', (p) => p.currentPlayer === 1, 6000);
  return { a, b, roomId };
}

test('win detection in all four directions (server rules)', () => {
  const play = (moves) => {
    const s = gameLogic.createGameState();
    let p = 1;
    let res;
    for (const c of moves) {
      const r = gameLogic.dropCoin(s.board, c, p);
      res = gameLogic.checkWin(s.board, c, r.row, p);
      p = p === 1 ? 2 : 1;
    }
    return res.win;
  };
  assert.equal(play([0, 0, 1, 1, 2, 2, 3]), true);
  assert.equal(play([0, 1, 0, 1, 0, 1, 0]), true);
  assert.equal(play([0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]), true);
  assert.equal(play([6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3]), true);
  assert.equal(play([0, 1, 2]), false);
});

test('room lifecycle: create, join, alternate turns, win, rematch', async () => {
  const { a, b } = await pair();
  for (let i = 0; i < 3; i++) {
    send(a, 'dropCoin', { column: 3 });
    await waitFor(b, 'coinDropped', (p) => p.column === 3);
    send(b, 'dropCoin', { column: 0 });
    await waitFor(a, 'coinDropped', (p) => p.column === 0);
  }
  send(a, 'dropCoin', { column: 3 });
  const end = await waitFor(b, 'gameEnd');
  assert.equal(end.winner, 1);
  assert.equal(end.winningCoords.length >= 4, true);
  send(a, 'requestRematch');
  await waitFor(b, 'rematchOffered');
  send(b, 'requestRematch');
  await waitFor(a, 'rematchAccepted');
});

test('rejects out-of-turn and illegal moves', async () => {
  const { a, b } = await pair();
  send(b, 'dropCoin', { column: 2 });
  const e1 = await waitFor(b, 'coinError');
  assert.equal(e1.reason, 'notYourTurn');
  send(a, 'dropCoin', { column: 9 });
  const e2 = await waitFor(a, 'coinError');
  assert.equal(e2.reason, 'invalidColumn');
});

test('spectators receive moves', async () => {
  const { a, roomId } = await pair();
  const s = await client();
  send(s, 'joinSpectator', { roomId, spectatorName: 'S' });
  await waitFor(s, 'spectatorJoined');
  send(a, 'dropCoin', { column: 4 });
  const m = await waitFor(s, 'coinDropped');
  assert.equal(m.column, 4);
});

test('a third player cannot join a full room', async () => {
  const { roomId } = await pair();
  const c = await client();
  send(c, 'joinRoom', { roomId, password: null, playerName: 'C' });
  await waitFor(c, 'roomError');
});

test('single-player bot answers a move', async () => {
  const a = await client();
  send(a, 'createSinglePlayer', { playerName: 'A', difficulty: 'easy' });
  await waitFor(a, 'roomCreated');
  await waitFor(a, 'turnChanged', (p) => p.currentPlayer === 1, 6000);
  send(a, 'dropCoin', { column: 3 });
  const reply = await waitFor(a, 'coinDropped', (p) => p.player === 2, 6000);
  assert.equal(typeof reply.column, 'number');
});
