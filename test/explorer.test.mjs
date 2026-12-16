import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext, Script } from 'node:vm';

const html = readFileSync(new URL('../code.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
const app = scripts.find(source => source.includes('const REPERTOIRE_DATA'));
assert.ok(app, 'Expected embedded explorer script');

test('inline scripts compile and literal DOM lookups have unique targets', () => {
  for (const script of scripts) new Script(script);
  const ids = [...html.split('<script>')[0].matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, id] of app.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)) {
    assert.ok(ids.includes(id), 'Missing #' + id);
  }
});

// Exercise the page's own model and board parser before canvas initialization.
const boundary = app.indexOf('const canvas =');
assert.ok(boundary > 0, 'Update the model extraction boundary after moving canvas setup');
const model = runInNewContext(app.slice(0, boundary) + '\n' +
  '({state, getActiveDataset, getPathToNode, getChildren, parseFenBoard})');

for (const mode of ['own', 'scout']) {
  for (const color of ['white', 'black']) {
    test(mode + ' / ' + color + ' tree, navigation and board layout', () => {
      Object.assign(model.state, { mode, color });
      const { nodes, defaultSelected } = model.getActiveDataset();
      const byId = new Map(nodes.map(node => [node.id, node]));
      assert.equal(byId.size, nodes.length);
      assert.equal(nodes[0].id, 'root');
      assert.equal(nodes[0].parent, null);
      assert.equal(nodes[0].ply, 0);
      assert.ok(byId.has(defaultSelected));

      // Check every parent before walking paths so cycles cannot hang the test.
      for (const node of nodes.slice(1)) {
        assert.ok(Number.isInteger(node.ply) && node.ply > 0, node.id);
        assert.equal(byId.get(node.parent)?.ply, node.ply - 1, node.id);
      }
      for (const node of nodes) {
        const { id, ply, fen } = node;
        if (node.transposeTo) assert.ok(byId.has(node.transposeTo), id);
        assert.equal(node.pos.length, 3, id);
        assert.ok(node.pos.every(Number.isFinite), id);
        assert.equal(fen.split(' ')[0].split('/').length, 8, id);
        const board = model.parseFenBoard(fen);
        assert.equal(board.length, 8, id);
        for (const row of board) {
          assert.equal(row.length, 8, id);
          assert.ok(row.every(p => p === null || /^[prnbqk]$/i.test(p)), id);
        }
        const path = model.getPathToNode(id);
        assert.equal(path.length, ply + 1, id);
        assert.equal(path[0].id, 'root', id);
        assert.equal(path.at(-1), node, id);
        model.state.maxDepth = ply;
        assert.equal(model.getChildren(id).length, 0, id);
        model.state.maxDepth = ply + 1;
        assert.deepEqual(model.getChildren(id), nodes.filter(n => n.parent === id), id);
      }
    });
  }
}
