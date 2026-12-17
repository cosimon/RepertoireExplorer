import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { createAnalysis } from '../analysis.mjs';
import { decisionIndex, candidates, accepts, delayedReply } from '../study.mjs';

test('recorded and engine replies wait at least 600 ms, overlapping engine time', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const played = [];
  const slow = new Promise(resolve => setTimeout(() => resolve('c5'), 900));
  const replies = ['e5', Promise.resolve('e6'), slow].map(reply =>
    delayedReply(reply).then(move => played.push(move)));
  t.mock.timers.tick(599);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(played, []);
  t.mock.timers.tick(1);
  await Promise.all(replies.slice(0, 2));
  assert.deepEqual(played, ['e5', 'e6']);
  t.mock.timers.tick(300);
  await replies[2];
  assert.equal(played[2], 'c5');
});

test('only prune targets rewind to the first negative decision on the player side', () => {
  assert.equal(decisionIndex([0, -0.1, 0.3], 'white'), -1);
  assert.equal(decisionIndex([0, 0.2, 0.1, -0.15], 'white'), 3);
  assert.equal(decisionIndex([0, 0.2, -0.01, -0.6], 'white'), 1);
  assert.equal(decisionIndex([0, -0.1, -0.3], 'black'), 2);
  assert.equal(decisionIndex([0, 0, 0.1, 0.2, -0.2, -1], 'black'), 4);
});

test('compare live alternatives from the player perspective and allow equal follow-ups', () => {
  const result = { choices: [
    { san: 'd5', pawns: 0.25 }, { san: 'Nf6', pawns: 0.25 },
    { san: 'e6', pawns: 0.31 }, { san: 'f5', pawns: 0.66 }
  ] };
  const moves = candidates(result, 'black', 'f5');
  assert.deepEqual(moves.map(m => m.score), [-0.25, -0.25, -0.31]);
  assert.ok(accepts('e6', moves, true));
  assert.ok(!accepts('f5', moves, true));
  assert.ok(accepts('Nf6', moves, false));
  assert.ok(accepts('e6', moves, false));
  assert.ok(!accepts('g5', moves, false));
  assert.deepEqual(candidates(result, 'black', 'd5'), []);
});

test('practice accepts a 30 centipawn loss but rejects 31 for either side', () => {
  for (const color of ['white', 'black']) {
    const sign = color === 'white' ? 1 : -1;
    const moves = candidates({ choices: [
      { san: 'Nf3', pawns: sign * 0.4 },
      { san: 'e4', pawns: sign * 0.1 },
      { san: 'd4', pawns: sign * 0.09 }
    ] }, color);
    assert.ok(accepts('e4', moves, false));
    assert.ok(!accepts('d4', moves, false));
    assert.ok(accepts('d4', moves, true));
  }
});

test('coach publishes only the final depth and keeps the first variation as the reply', t => {
  let worker, result;
  const sent = [];
  globalThis.Worker = class {
    constructor() { worker = this; }
    postMessage(command) { sent.push(command); }
    terminate() {}
  };
  t.after(() => { delete globalThis.Worker; });
  const engine = createAnalysis(value => { result = value; }, assert.fail, { coaching: true });
  t.after(engine.close);
  engine.select(new Chess().fen());
  const emit = data => worker.onmessage({ data });
  emit('uciok');
  assert.ok(sent.includes('setoption name MultiPV value 4'));
  emit('readyok');
  emit('info depth 9 multipv 1 score cp 35 pv e2e4');
  emit('info depth 9 multipv 2 score cp 33 pv c2c4');
  emit('info depth 9 multipv 3 score cp 29 pv g1f3');
  emit('info depth 10 multipv 1 score cp 30 pv d2d4');
  emit('info depth 10 multipv 2 score cp 28 pv e2e4');
  assert.equal(result, undefined);
  emit('bestmove d2d4');
  assert.equal(result.line, 'd4');
  assert.deepEqual(candidates(result, 'white'), [{ san: 'd4', score: 0.3 }, { san: 'e4', score: 0.28 }]);
});
