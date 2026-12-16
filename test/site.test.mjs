import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { siteFiles } from '../scripts/site.mjs';

test('Pages assets resolve below the repository path and the bundled worker imports locally', async () => {
  const files = await siteFiles();
  const html = files.get('index.html');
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
  assert.equal(events.at(-1).result.white.openings[0].name, 'Sicilian Defense');
});
