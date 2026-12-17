import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';
import { createAnalysis, parseInfo, scanRepertoire } from '../analysis.mjs';

const board = new Chess();
const start = board.fen();
board.move('e4');
const black = board.fen();
board.move('e5');
const white = board.fen();

test('sync scans both trees once per FEN and ignores late output after replacement', async t => {
  const sent = [], counts = [];
  let worker;
  globalThis.Worker = class {
    constructor() { worker = this; }
    postMessage(command) { sent.push(command); }
    terminate() { this.closed = true; }
    emit(data) { this.onmessage({ data }); }
  };
  t.after(() => { delete globalThis.Worker; });
  const data = {
    white: { nodes: [{ fen: start }, { fen: black }] },
    black: { nodes: [{ fen: start }, { fen: white }] },
  };
  const scan = () => scanRepertoire(data, (results, total) => counts.push([results.size, total]), assert.fail);
  const old = scan();
  old.close();
  worker.emit('readyok');
  assert.deepEqual(sent, ['uci']);
  const current = scan();
  t.after(current.close);
  worker.emit('uciok');
  worker.emit('readyok');
  for (const [fen, move] of [[start, 'e2e4'], [black, 'e7e5'], [white, 'g1f3']]) {
    assert.equal(sent.at(-2), 'position fen ' + fen);
    assert.equal(sent.at(-1), 'go depth 6 nodes 1500');
    worker.emit('info depth 5 score cp 32 pv ' + move);
    worker.emit('bestmove ' + move);
    await Promise.resolve();
  }
  assert.deepEqual(counts.slice(1), [[0, 3], [1, 3], [2, 3], [3, 3]]);
  assert.equal(current.results.get(black).label, '-0.32');
  assert.equal(current.results.get(black).line, 'e5');
  assert.equal(current.results.get(white).line, 'Nf3');
  assert.ok(worker.closed);
});

test('Stockfish scores use White perspective and the line uses SAN', () => {
  assert.deepEqual(parseInfo(black, 'info depth 12 score cp 35 nodes 400 pv b8c6 g1f3'), {
    depth: 12, label: '-0.35', pawns: -0.35, line: 'Nc6 Nf3',
  });
  assert.equal(parseInfo(start, 'info depth 9 score cp 0 pv e2e4').label, '0.00');
  assert.equal(parseInfo(start, 'info depth 9 score cp 10 lowerbound pv e2e4'), undefined);
  const game = new Chess();
  for (const move of ['f3', 'e5', 'g4']) game.move(move);
  const mate = parseInfo(game.fen(), 'info depth 1 score mate 1 pv d8h4');
  assert.equal(mate.label, '-M1');
  assert.equal(mate.line, 'Qh4#');
  assert.equal(parseInfo(game.fen(), 'info depth 1 score mate 1 pv d8h4', true).line, 'Qh4#');
});

test('rapid navigation drains stale output, reuses finished scores and stops on teardown', t => {
  const sent = [], updates = [];
  let worker;
  globalThis.Worker = class {
    constructor() { worker = this; }
    postMessage(command) { sent.push(command); }
    terminate() { this.closed = true; }
    emit(data) { this.onmessage({ data }); }
  };
  t.after(() => { delete globalThis.Worker; });
  const engine = createAnalysis(result => updates.push(result), () => assert.fail('worker failed'));
  t.after(engine.close);
  engine.select(start);
  worker.emit('uciok');
  worker.emit('readyok');
  assert.deepEqual(sent.slice(0, 3), ['uci', 'isready', 'position fen ' + start]);
  engine.select(black);
  engine.select(white);
  worker.emit('info depth 5 score cp 40 pv e2e4');
  assert.ok(updates.every(result => !result));
  assert.equal(sent.at(-1), 'stop');
  worker.emit('bestmove e2e4');
  assert.equal(sent.at(-2), 'position fen ' + white);
  worker.emit('info depth 15 score cp 22 pv g1f3');
  worker.emit('bestmove g1f3');
  assert.equal(engine.results.size, 1);
  assert.equal(engine.results.get(white).label, '+0.22');
  const count = sent.length;
  engine.select('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(updates.at(-1).line, 'Checkmate');
  engine.select(white);
  assert.equal(updates.at(-1).line, 'Nf3');
  assert.equal(sent.length, count);
  engine.close();
  assert.ok(worker.closed);
});
