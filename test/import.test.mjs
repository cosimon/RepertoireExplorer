import assert from 'node:assert/strict';
import test from 'node:test';
import { checkProfiles, importGames, importPgn, restoreGames } from '../import.mjs';

const lichessGame = {
  variant: 'standard', players: { white: { user: { id: 'alice' } }, black: {} },
  moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7 c4', winner: 'white',
};
const chessGame = {
  rules: 'chess', white: { username: 'Bob' }, black: { username: 'Alice' },
  pgn: '[Result "0-1"]\r\n\r\n1. d4 {[%clk 0:03:00]} 1... Nf6 2. c4 0-1',
};

test('both providers merge by side, with personal outcomes and legal opening positions', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/archives')) return Response.json({ archives: ['https://api.chess.com/pub/player/alice/games/2026/05'] });
    if (url.endsWith('/2026/05')) return Response.json({ games: [
      chessGame, { ...chessGame, rules: 'chess960' },
      { ...chessGame, white: { username: 'ALICE' }, black: { username: 'Bob' },
        pgn: '[Result "1/2-1/2"]\n\n1. e4 c5 1/2-1/2' },
    ] });
    assert.match(url, /lichess\.org\/api\/games\/user\/alice\?/);
    assert.equal(options.headers.Accept, 'application/x-ndjson');
    return new Response([lichessGame, { ...lichessGame, moves: 'e4 illegal' },
      { ...lichessGame, variant: 'atomic' }].map(g => JSON.stringify(g)).join('\n') + '\n');
  });
  const input = { liUser: 'alice', ccUser: 'Alice' };
  const records = [];
  const result = await importGames(input, undefined, undefined, records);
  assert.deepEqual(records.map(r => r.key), ['cc', 'cc', 'li']);
  assert.equal(records[2].game.moves, lichessGame.moves);
  assert.deepEqual(restoreGames(structuredClone({ input, records })), result);
  assert.throws(() => restoreGames({ input, records: [] }));
  assert.throws(() => restoreGames({ input, records: [{ key: 'li', game: { winner: 'white', moves: 'illegal', white: 'alice' } }] }));
  assert.equal(mock.mock.callCount(), 3);
  const white = result.white.nodes;
  assert.equal(white[0].games, 2);
  assert.equal(white[1].games, 2);
  assert.equal(white[1].winRate, 50);
  assert.equal(white[1].drawRate, 50);
  assert.equal(white.filter(n => n.parent === white[1].id).length, 2);
  assert.equal(Math.max(...white.map(n => n.ply)), 20);
  assert.equal(white.find(n => n.ply === 20).move, '10... Nbd7');
  const black = result.black.nodes;
  assert.equal(black[0].games, 1);
  assert.equal(black[2].winRate, 100);
  assert.deepEqual(black[2].lastMove, ['g8', 'f6']);
  assert.match(black[2].fen, /^rnbqkb1r\/pppppppp\/5n2/);
});

test('duplicate IDs count once per provider and distinct games with identical moves survive', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/archives')) return Response.json({ archives: ['2026/05'] });
    if (url.endsWith('/2026/05')) return Response.json({
      games: ['same', 'same'].map(uuid => ({ ...chessGame, uuid })),
    });
    return new Response(['same', 'same', 'other'].map(id => JSON.stringify({ ...lichessGame, id })).join('\n'));
  });
  const input = { ccUser: 'Alice', liUser: 'alice' };
  const records = [];
  const result = await importGames(input, undefined, undefined, records);
  assert.deepEqual(records.map(r => r.key), ['cc', 'li', 'li']);
  assert.equal(result.black.nodes[0].games, 1);
  assert.equal(result.white.nodes[0].games, 2);
  assert.deepEqual(restoreGames({ input, records }), result);
});

test('repeat sync unions both providers, skips saved moves and keeps games outside the slider', async t => {
  let round = 0;
  const downloads = [];
  const exports = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/archives')) return Response.json({ archives: ['2020/01', '2020/02'] });
    if (url.includes('/2020/')) {
      downloads.push(url.slice(-2));
      const uuid = url.endsWith('/01') ? 'older' : round === 2 ? 'new' : 'shared';
      return Response.json({ games: [{ ...chessGame, uuid }] });
    }
    if (url.includes('/export/_ids')) {
      assert.equal(options.method, 'POST');
      exports.push(options.body);
      return Response.json({ ...lichessGame, id: 'new', winner: 'black' });
    }
    assert.equal(new URL(url).searchParams.get('moves'), String(round === 0));
    return Response.json({ ...lichessGame, id: round === 2 ? 'new' : 'shared',
      moves: round === 0 ? lichessGame.moves : undefined });
  });
  const input = { ccUser: 'Alice', liUser: 'alice', limits: { cc: 2, li: 1 } };
  const initial = [], repeated = [], merged = [];
  const first = await importGames(input, undefined, undefined, initial);
  round++;
  assert.deepEqual(await importGames(input, undefined, undefined, repeated, initial), first);
  assert.deepEqual(downloads, ['02', '01', '02']);
  assert.deepEqual(exports, []);
  round++;
  input.limits.cc = 1;
  const result = await importGames(input, undefined, undefined, merged, repeated);
  assert.deepEqual(exports, ['new']);
  assert.deepEqual(merged.map(r => r.key + '/' + r.game.id),
    ['cc/new', 'cc/shared', 'cc/older', 'li/new', 'li/shared']);
  assert.equal(result.white.nodes[0].winRate, 50);
  assert.equal(result.black.nodes[0].games, 3);
  assert.deepEqual(restoreGames({ input, records: merged }), result);
});

test('one-sided history gives the other color an empty starting position', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json(lichessGame));
  const { black } = await importGames({ liUser: 'alice' });
  assert.equal(black.nodes.length, 1);
  assert.equal(black.nodes[0].games, 0);
  assert.equal(black.nodes[0].winRate, 0);
});

test('stopping at the requested count closes a still-streaming Lichess response', async t => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      const data = new TextEncoder().encode(JSON.stringify(lichessGame) + '\n');
      controller.enqueue(data.slice(0, 12));
      controller.enqueue(data.slice(12));
    },
    cancel() { cancelled = true; },
  });
  t.mock.method(globalThis, 'fetch', async () => new Response(body));
  const result = await importGames({ liUser: 'alice', limits: { li: 1 } });
  assert.equal(result.white.nodes[0].games, 1);
  assert.equal(cancelled, true);
});

test('no silent partial import on failed second account, empty history or rate limit', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/archives')) return Response.json({ archives: ['2026/05'] });
    if (url.endsWith('/2026/05')) return Response.json({ games: [chessGame] });
    if (url.includes('empty')) return new Response('');
    return new Response(null, { status: url.includes('missing') ? 404 : 429 });
  });
  await assert.rejects(importGames({ccUser:'alice', liUser:'missing'}), /Game export unavailable/);
  await assert.rejects(importGames({liUser:'empty'}), /no usable/);
  await assert.rejects(importGames({liUser:'alice'}), /Rate limit/);
  await assert.rejects(importGames({ccUser:'../'}), /username/);
});

test('profile checks fetch only counts and exclude Chess960 records', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/alice/stats')) return Response.json({
      chess_blitz: { record: { win: 8, loss: 4, draw: 1 } },
      chess_daily: { record: { win: 2 } },
      chess960_daily: { record: { win: 100 } },
    });
    if (url.endsWith('/api/user/alice')) return Response.json({ count: { all: 26000 } });
    throw new Error('Unexpected game download');
  });
  const profiles = await checkProfiles({ ccUser: 'Alice', liUser: 'Alice' });
  assert.deepEqual(profiles.map(p => [p.count, p.max]), [[15, 15], [26000, 5000]]);
  assert.equal(mock.mock.callCount(), 2);
});

test('independent limits take newest games and progress counts both providers', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/archives')) return Response.json({ archives: ['2026/04', '2026/05'] });
    if (url.endsWith('/2026/05')) return Response.json({ games: [
      { ...chessGame, pgn: '[Result "1-0"]\n1. e4 e5 1-0' }, chessGame,
    ] });
    assert.equal(new URL(url).searchParams.get('max'), '2');
    return new Response([lichessGame, lichessGame].map(g => JSON.stringify(g)).join('\n'));
  });
  const events = [];
  const result = await importGames({ccUser:'alice',liUser:'alice',limits:{cc:1,li:2}}, undefined, e => events.push(e));
  assert.equal(result.black.nodes[1].move, '1. d4');
  assert.equal(result.black.nodes[0].games, 1);
  assert.equal(result.white.nodes[0].games, 2);
  assert.deepEqual(events.filter(e => e.stage === 'Reading games').map(e => e.completed), [1,2,3]);
  assert.ok(events.every(e => e.total === 3));
  assert.match(events.at(-1).stage, /Building/);
});

test('invalid slider limits fail before downloading', async t => {
  const mock = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected request'));
  for (const li of [0, -1, 1.5, 5001]) {
    await assert.rejects(importGames({liUser:'alice',limits:{li}}), /Choose between/);
  }
  assert.equal(mock.mock.callCount(), 0);
});

test('opening families split common prefixes and preserve outcomes and total games', async t => {
  const games = ['e4 c5 Nf3 d6', 'e4 e6 d4 d5', 'e4 c5 c3'].map((moves, i) =>
    JSON.stringify({ ...lichessGame, moves, winner: i === 1 ? 'black' : 'white' }));
  t.mock.method(globalThis, 'fetch', async () => new Response(games.join('\n')));
  const { white } = await importGames({ liUser: 'alice' });
  assert.equal(white.nodes[0].games, 3);
  const [sicilian, french] = white.openings;
  assert.equal(sicilian.name, 'Sicilian Defense');
  assert.equal(french.name, 'French Defense');
  assert.equal(sicilian.nodes[0].games, 2);
  assert.equal(sicilian.nodes[0].winRate, 100);
  assert.equal(french.nodes[0].winRate, 0);
  assert.ok(!sicilian.nodes.some(n => n.move === '1... e6'));
  assert.equal(white.openings.reduce((n, o) => n + o.games, 0), white.nodes[0].games);
});

test('PGN files are processed locally and matched by color and username', t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('File import made a network request'));
  const pgn = [
    '[Event "First"]\n[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 1-0',
    '[Event "Second"]\n[White "Bob"]\n[Black "Alice"]\n' + chessGame.pgn,
    '[Event "Variant"]\n[Variant "Chess960"]\n[White "Alice"]\n' + chessGame.pgn,
  ].join('\r\n\r\n');
  const result = importPgn({ liUser: 'alice' }, pgn);
  assert.equal(result.white.nodes[0].games, 1);
  assert.equal(result.black.nodes[0].games, 1);
  assert.equal(result.black.nodes[1].move, '1. d4');
  assert.equal(result.white.nodes[0].winRate, 100);
  assert.throws(() => importPgn({ ccUser: 'unknown' }, pgn), /No standard games/);
  assert.throws(() => importPgn({ ccUser: 'alice', liUser: 'bob' }, pgn), /one username/);
});

test('browser fetch failures suggest the file fallback', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(checkProfiles({ ccUser: 'bob' }), /Chess.com.*PGN/);
});
