import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { siteFiles } from '../scripts/site.mjs';

test('Pages assets resolve below the repository path and the bundled worker imports locally', async () => {
  const files = await siteFiles();
  const html = files.get('index.html');
  assert.equal(files.has('preview.js'), false);
  assert.doesNotMatch(html, /id="welcome" aria-busy="true"/);
  for (const name of ['index.html', 'sync-worker.js', 'study.js']) {
    assert.doesNotMatch(files.get(name).toString(), /preview\.js|indexedDB|localStorage|repertoire-explorer\.settings/);
  }
  assert.ok(files.get('stockfish.js').length);
  assert.ok(WebAssembly.validate(files.get('stockfish.wasm')));
  assert.match(files.get('stockfish-license.txt').toString(), /GNU GENERAL PUBLIC LICENSE/);
  assert.doesNotMatch(html, /node_modules|cdn\.tailwindcss\.com|\/api\/(profiles|import)/);
  assert.match(files.get('site.css'), /\.text-primary\s*\{/);
  const base = new URL('https://example.github.io/ChessRepertoire/');
  for (const [, ref] of html.matchAll(/(?:href=|src=|new Worker\(|import\()['"]([^'"]+)/g)) {
    const url = new URL(ref, base);
    if (url.origin !== base.origin) continue;
    assert.ok(url.href.startsWith(base.href), ref);
    assert.ok(files.has(url.href.slice(base.href.length)), ref);
  }
  const events = [];
  const self = { postMessage: event => events.push(event) };
  runInNewContext(new TextDecoder().decode(files.get('sync-worker.js')), { self, AbortSignal });
  const file = new Blob(['[Event "Test"]\n[White "Ada"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 c5 1-0']);
  await self.onmessage({ data: { file, input: { ccUser: 'ada' } } });
  assert.equal(events[0].progress.completed, 1);
  assert.equal(events.at(-1).result.savedGames, undefined);
  assert.equal(events.at(-1).result.white.openings[0].name, 'Sicilian Defense');
});

test('only the preview returns accepted game records and rebuilds them offline', async () => {
  const files = await siteFiles({ preview: true });
  assert.match(files.get('index.html'), /id="welcome" aria-busy="true"/);
  assert.match(files.get('index.html'), /src="\.\/preview\.js"/);
  assert.match(files.get('preview.js').toString(), /indexedDB/);
  const events = [];
  const self = { postMessage: event => events.push(structuredClone(event)) };
  runInNewContext(new TextDecoder().decode(files.get('sync-worker.js')), { self, AbortSignal });
  const file = new Blob(['[Event "Test"]\n[White "Ada"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 c5 1-0']);
  await self.onmessage({ data: { file, input: { ccUser: 'ada' } } });
  const { savedGames, ...tree } = events.at(-1).result;
  assert.equal(savedGames.records[0].game.moves, 'e4 c5');
  await self.onmessage({ data: { input: { savedGames } } });
  assert.deepEqual(events.at(-1).result, tree);
  await self.onmessage({ data: { input: { savedGames: {} } } });
  assert.ok(events.at(-1).error);
});
