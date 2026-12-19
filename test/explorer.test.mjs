import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext, Script } from 'node:vm';
import { restoreGames } from '../import.mjs';

const html = readFileSync(new URL('../code.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
const app = scripts.find(source => source.includes('let repertoire'));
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
  '({state, getActiveDataset, getPathToNode, getChildren, passesFilters, parseFenBoard, sampleOpenings, growTree, projectTree, treeOffsetY3D, layout2D, project2D, nodeRadius, repel, relaxTree})');

function importedLines(...lines) {
  return restoreGames({
    input: { liUser: 'alice' },
    records: lines.map((moves, i) => ({
      key: 'li', game: { moves, white: 'alice', winner: i ? 'black' : 'white' },
    })),
  });
}

test('move orders share results and replies while preserving the selected route', () => {
  const data = importedLines('Nf3 d5 d4 Nf6', 'Nf3 d5 d4 Nf6', 'd4 d5 Nf3 e6');
  const view = runInNewContext(app.slice(0, boundary) + `
    repertoire = data;
    state.minGames = 1;
    ({state, getChildren, getNode, getPathToNode, positionGraph});
  `, { data });
  const joins = data.white.nodes.filter(n => n.ply === 3);
  assert.equal(joins.length, 1);
  const [join] = joins;
  assert.equal(join.games, 3);
  assert.equal(join.winRate, 33.3);
  assert.deepEqual(join.incoming.map(e => e.games), [2, 1]);
  const alternate = join.incoming[1].parent;
  const [arrival] = view.getChildren(alternate);
  assert.equal(arrival.id, join.id);
  assert.equal(arrival.games, 1);
  assert.equal(arrival.winRate, 0);
  view.state.route = view.getPathToNode(alternate).map(n => n.id);
  const replies = view.getChildren(join.id);
  assert.deepEqual(Array.from(replies, n => n.move), ['2... Nf6', '2... e6']);
  const path = view.getPathToNode(replies[0].id);
  assert.deepEqual(Array.from(path, n => n.move), ['Start', '1. d4', '1... d5', '2. Nf3', '2... Nf6']);
  view.state.route = path.map(n => n.id);
  assert.equal(view.getNode(join.id).parent, alternate);
  assert.deepEqual(view.getNode(join.id).lastMove, ['g1', 'f3']);
  assert.equal(view.getNode(join.id).games, 3);
  view.state.minGames = 2;
  assert.equal(view.getNode(join.id).move, '2. d4');
  assert.equal(view.getChildren(join.id).length, 1);
  view.state.minGames = 3;
  assert.equal(view.positionGraph().visible.size, 1);
});

test('castling rights, legal en passant and repetition depth distinguish positions', () => {
  for (const lines of [
    ['e4 a6 e5 b6 Nf3 d5', 'e4 a6 e5 d5 Nf3 b6'],
    ['h4 a6 Rh3 a5 Rh1', 'h4 a6 Nf3 a5 Ng1'],
  ]) {
    const nodes = importedLines(...lines).white.nodes.filter(n => n.ply === lines[0].split(' ').length);
    assert.equal(nodes.length, 2);
    assert.equal(nodes[0].fen.split(' ')[0], nodes[1].fen.split(' ')[0]);
  }
  const { nodes } = importedLines('Nf3 Nf6 Ng1 Ng8 e4', 'e4').white;
  assert.deepEqual(nodes.filter(n => n.move.endsWith('e4')).map(n => n.ply), [1, 5]);
});

test('tree spacing controls exclude automatic forces', () => {
  assert.doesNotMatch(html, /id="(?:gravity|repulsion)(?:-value)?"/);
  assert.match(html, /id="branch-spread"/);
  assert.match(html, /id="level-spacing"/);
});

test('tree filters default to four games and twenty half-moves', () => {
  assert.equal(model.state.minGames, 4);
  assert.equal(model.state.maxDepth, 20);
  assert.match(html, /id="min-games"[^>]*value="4"/);
  assert.match(html, /id="depth-slider"[^>]*value="20"/);
});

test('scatter plot uses player results, engine overrides and symmetric scores', () => {
  const view = runInNewContext(app.slice(0, boundary) + `
    scan = { results: new Map([['known', { pawns: 0.5 }]]) };
    ({state, repertoire, matrixPoint, matrixX, deep() {
      analysis = { results: new Map([['known', { pawns: -1 }]]) };
    }});
  `);
  const node = { fen: 'known', winRate: 55, drawRate: 15 };
  const white = view.matrixPoint(node);
  assert.equal(white.wins, 55);
  assert.ok(white.x > view.matrixX(0));
  view.state.color = 'black';
  const black = view.matrixPoint(node);
  assert.equal(black.wins, 30);
  assert.equal(black.x + white.x, 2 * view.matrixX(0));
  view.repertoire.imported = true;
  view.state.boardFlipped = true;
  assert.equal(view.matrixPoint(node).wins, 55);
  assert.equal(view.matrixPoint(node).score, -0.5);
  view.deep();
  assert.equal(view.matrixPoint(node).score, 1);
  assert.ok(view.matrixX(100) < view.matrixPoint({fen: 'pending', eval: '+0.25'}).x);
});

test('scatter clicks find the nearest point and cycle through overlapping moves', () => {
  const hit = runInNewContext(app.slice(0, boundary) + '\nmatrixHit');
  const points = [10, 10, 11, 30].map((x, id) => ({ x, y: 50, node: { id } }));
  assert.equal(hit(points, 11, 50), points[2]);
  for (let i = 0; i < 3; i++) assert.equal(hit(points, 10, 50, i), points[(i + 1) % 3]);
  assert.equal(hit(points, 10, 80), undefined);
});

test('ground ticks rotate with the tree and point along projected radii', () => {
  const lines = [];
  let start;
  const ctx = {
    save() {}, restore() {}, stroke() {}, fill() {}, arc() {}, closePath() {},
    beginPath() { start = null; },
    moveTo(x, y) { start = [x, y]; },
    lineTo(x, y) { if (start) lines.push([...start, x, y]); },
  };
  const state = { zoom: 1.2, panX: 30, panY: -10, pitch: 0.45, yaw: 0 };
  const tree = { radius: 200, height: 400, rise: 360 };
  const draw = runInNewContext(app.slice(app.indexOf('const groundRings'), app.indexOf('let cachedTree')) +
    '\ndrawGround', { ctx, state, projectTree: model.projectTree });
  draw(tree, 900, 600);
  const initial = lines.splice(0);
  state.yaw = 1.3;
  draw(tree, 900, 600);
  assert.notDeepEqual(lines, initial);
  const [inner, outer] = model.projectTree(tree, 900, 600, state, [
    { x: 57.5, y: -8, z: 0 }, { x: 62.5, y: -8, z: 0 },
  ]);
  assert.deepEqual(lines[0], [inner.sx, inner.sy, outer.sx, outer.sy]);
  assert.equal(lines.length, 40);
  const [center] = model.projectTree(tree, 900, 600, state, [{ x: 0, y: -8, z: 0 }]);
  for (const [x, y, u, v] of lines) {
    const cross = (x - center.sx) * (v - y) - (y - center.sy) * (u - x);
    assert.ok(Math.abs(cross) < 1e-8);
  }
});

test('synced outlines favor the repertoire side, independent of board orientation', () => {
  const view = runInNewContext(app.slice(0, boundary) + `
    repertoire.imported = true;
    scan = { results: new Map([['known', { pawns: 0.5 }]]) };
    ({state, color: fen => outlineColor(treeScore({fen}), GRAPH_PALETTES.magma),
      pal: GRAPH_PALETTES.magma, outlineColor});
  `);
  assert.equal(view.color('pending'), null);
  assert.equal(view.color('known'), view.pal.evalGood);
  view.state.boardFlipped = true;
  assert.equal(view.color('known'), view.pal.evalGood);
  view.state.color = 'black';
  assert.equal(view.color('known'), view.pal.evalBad);
  assert.equal(view.outlineColor(0, view.pal), view.pal.evalEven);
});

test('right panel explains scores, forced mates and finished games', () => {
  const verdict = runInNewContext(app.slice(0, boundary) + '\nengineVerdict');
  assert.equal(verdict({ depth: 5, label: '+0.45', pawns: 0.45 }), 'White is better');
  assert.equal(verdict({ depth: 4, label: '-0.60', pawns: -0.6 }), 'Black is better');
  assert.equal(verdict({ depth: 6, label: '0.00', pawns: 0 }), 'Roughly equal');
  assert.equal(verdict({ depth: 3, label: '-M2', pawns: -100 }), 'Black mates in 2');
  assert.equal(verdict({ label: '½–½', line: 'Draw' }), 'Draw');
});

test('node radii distinguish rare and frequent moves across zoom levels', () => {
  const { nodeRadius } = model;
  for (const scale of [0.24, 1, 3]) {
    const sizes = [1, 10, 100, 1000, 5000].map(games => nodeRadius(games, 5000, scale));
    assert.ok(sizes[0] >= 3 && sizes.at(-1) <= 16);
    assert.ok(sizes.every((r, i) => i === 0 || r > sizes[i - 1]));
    assert.equal(nodeRadius(10, 50, scale), sizes[3]);
  }
  assert.equal(nodeRadius(0, 0, 1), 3);
});

test('Chessground follows selection, clears highlights at Start and flips only the view', () => {
  const updates = [];
  const board = runInNewContext(app.slice(0, boundary) + `
    chessground = { set: position => updates.push(position) };
    renderSquares = () => {};
    ({state, getActiveDataset, renderBoard});
  `, { updates });
  const [root, move] = board.getActiveDataset().nodes;
  board.renderBoard(move);
  board.state.boardFlipped = true;
  board.renderBoard(move);
  board.renderBoard(root);
  assert.deepEqual(updates.map(p => p.orientation), ['white', 'black', 'black']);
  assert.deepEqual(updates.map(p => p.fen), [move.fen, move.fen, root.fen]);
  assert.deepEqual(updates.map(p => p.lastMove), [move.lastMove, move.lastMove, undefined]);
  assert.ok(Object.hasOwn(updates[2], 'lastMove'));
});

for (const color of ['white', 'black']) {
  test(color + ' tree, navigation and board layout', () => {
    model.state.color = color;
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

test('minimum games is inclusive and composes with depth and move navigation', () => {
  const previous = { ...model.state };
  try {
    Object.assign(model.state, { color: 'white', minGames: 190, maxDepth: 7 });
    const path = model.getPathToNode('qgd_bg5');
    assert.equal(path.findLast(model.passesFilters).id, 'qgd_e6');
    assert.deepEqual(Array.from(model.getChildren('d4_d5_c4'), n => n.id), ['qgd_e6']);
    assert.equal(model.getChildren('qgd_e6').length, 0);
    model.state.maxDepth = 2;
    assert.equal(path.findLast(model.passesFilters).id, 'd4_d5');
    assert.ok(model.passesFilters({ ply: 0, games: 0 }));
  } finally {
    Object.assign(model.state, previous);
  }
});

test('2D move labels stay centered, clickable across their width and legible on each fill', () => {
  const { labelBounds, labelInk, hit } = runInNewContext(app.slice(0, boundary) +
    app.slice(app.indexOf('function hit(item'), app.indexOf('let isDragging')) +
    '\n({ labelBounds, labelInk, hit })');
  const point = { sx: 120, sy: 80, scale: 1 };
  point.label = labelBounds(point, 60, false);
  assert.equal(point.label.x, 80);
  assert.equal(point.label.y, 67);
  assert.ok(hit(point, 158, 80));
  assert.ok(!hit(point, 161, 80));
  assert.ok(!hit(point, 120, 96));
  point.label = labelBounds(point, 60, true);
  assert.ok(hit(point, 120, 96));
  assert.equal(labelInk('#373432'), '#ffffff');
  assert.equal(labelInk('#fde047'), '#000000');
});

for (const flat of [true, false]) {
  test(`${flat ? '2D' : '3D'} wheel zoom holds a panned branch under the pointer`, () => {
    const state = { ...model.state, flat, zoom: 1.2, panX: 110, panY: -80, yaw: 0.75, pitch: 0.32 };
    const tree = flat
      ? { columns: 3, depth2D: 4, points: [{ node: { ply: 1 }, x: 0 }] }
      : { radius: 200, height: 400, rise: 360, points: [{ x: 80, y: 150, z: 40 }] };
    const project = () => (flat ? model.project2D : model.projectTree)(tree, 800, 600, state)[0];
    const { sx, sy } = project();
    let wheel;
    const canvas = {
      getBoundingClientRect: () => ({ left: 100, top: 50, width: 800, height: 600 }),
      addEventListener(type, handler) { if (type === 'wheel') wheel = handler; },
    };
    const context = { state, canvas, treeOffsetY3D: model.treeOffsetY3D, revealAfterSettling: true,
      draw3DTree() { assert.equal(state.revealSelection, false); },
    };
    runInNewContext(app.slice(app.indexOf('function zoomBy('), app.indexOf('// Color tabs (White vs Black)')), context);
    for (const deltaY of [-100, 100, -6000, -100, 8000, 100]) {
      wheel({ deltaY, clientX: sx + 100, clientY: sy + 50, preventDefault() {} });
      assert.equal(context.revealAfterSettling, false);
      const point = project();
      assert.ok(Math.hypot(point.sx - sx, point.sy - sy) < 1e-9);
    }
    assert.equal(state.zoom, 0.45);
  });
}

test('2D places replies in separate columns on equal ply rows without perspective', () => {
  const nodes = [
    { id: 'root', parent: null, ply: 0 },
    { id: 'a', parent: 'root', ply: 1 }, { id: 'b', parent: 'root', ply: 1 },
    { id: 'c', parent: 'a', ply: 2 }, { id: 'd', parent: 'a', ply: 2 },
  ];
  const tree = model.layout2D(nodes);
  const view = camera => model.project2D(tree, 900, 600, { ...model.state, ...camera });
  const [root, a, c, d, b] = view();
  assert.ok(root.sy > a.sy && a.sy > c.sy);
  assert.equal(a.sy, b.sy);
  assert.equal(a.sx, (c.sx + d.sx) / 2);
  assert.ok(c.sx < d.sx && d.sx < b.sx);
  assert.deepEqual(view({ yaw: 1, pitch: 0.7 }), view());
  const shifted = view({ panX: 10, panY: 15, zoom: 2 });
  assert.equal(shifted[2].sx, 460 + 2 * (c.sx - 450));
  assert.equal(shifted[2].sy, 315 + 2 * (c.sy - 300));
  const [only] = model.project2D(model.layout2D(nodes.slice(0, 1)), 900, 600, model.state);
  assert.equal(only.sx, 450);
  assert.equal(only.sy, 300);
});

test('3D branches rise from their parent at independent distances from the trunk', () => {
  for (const color of ['white', 'black']) {
    model.state.color = color;
    const source = model.getActiveDataset();
    for (const ds of [source, ...model.sampleOpenings(source, color)]) {
      const tree = model.growTree(ds.nodes);
      const points = new Map(tree.points.map(p => [p.node.id, p]));
      assert.equal(points.size, ds.nodes.length);
      assert.equal(points.get('root').y, 0);
      for (const p of tree.points) {
        assert.ok([p.x, p.y, p.z].every(Number.isFinite));
        if (p.node.parent) assert.ok(p.y > points.get(p.node.parent).y);
      }
      if (ds === source) {
        const forks = tree.points.filter(p => p.node.ply === 1);
        assert.ok(new Set(forks.map(p => Math.round(Math.hypot(p.x, p.z)))).size > 1);
      } else {
        assert.equal(ds.nodes[0].games, ds.games);
        assert.ok(points.has(ds.defaultSelected));
      }
      const view = model.projectTree(tree, 990, 610, model.state);
      for (const point of view) {
        assert.ok(point.scale > 0 && Number.isFinite(point.scale));
        if (!point.node.parent) continue;
        const parent = view.find(p => p.node.id === point.node.parent);
        assert.ok(point.sy < parent.sy, point.node.id + ' should appear above its parent');
      }
      const turned = model.projectTree(tree, 990, 610, { ...model.state, yaw: 1.4 });
      if (tree.columns.length > 1) {
        assert.ok(turned.some((p, i) => Math.abs(p.sx - view[i].sx) > 1));
      } else {
        assert.ok(turned.every(p => p.sx === 495));
      }
    }
  }
});

test('variations spiral around each line across successive forks', () => {
  const nodes = [{ id: 'root', parent: null, ply: 0 }];
  function fork(parent, ply, prefix, count) {
    nodes.push({ id: prefix, parent, ply, games: 100 });
    for (let i = 0; i < count; i++) nodes.push({ id: prefix + i, parent, ply, games: 1 });
  }
  fork('root', 1, 'a', 8);
  fork('a', 2, 'b', 4);
  fork('a0', 2, 'c', 6);
  const { points, columns } = model.growTree(nodes);
  for (const line of columns.slice(0, 2)) {
    const sides = points.filter(p => p.parent?.column === line && p.column !== line);
    assert.equal(sides.length, line === columns[0] ? 12 : 6);
    let previous, radius = 0;
    for (const p of sides) {
      const x = p.x - p.parent.x, z = p.z - p.parent.z;
      const angle = Math.atan2(z, x);
      if (previous !== undefined) {
        const turn = (angle - previous + 2 * Math.PI) % (2 * Math.PI);
        assert.ok(Math.abs(turn * 180 / Math.PI - 137.507764) < 1e-6);
      }
      assert.ok(Math.hypot(x, z) > radius);
      radius = Math.hypot(x, z);
      previous = angle;
    }
  }
});

test('repulsion pushes both neighbors apart and rapidly falls to zero', () => {
  function push(distance) {
    const a = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0 };
    const b = { ...a, x: distance };
    model.repel(a, b, 100, 10);
    assert.equal(a.fx + b.fx, 0);
    assert.ok(Number.isFinite(b.fx));
    return b.fx;
  }
  assert.ok(push(10) > 20 * push(75));
  assert.equal(push(100), 0);
  assert.equal(push(200), 0);
  assert.notEqual(push(0), 0);
});

test('layout forces affect 3D spacing while the root stays fixed and branches grow upward', () => {
  model.state.color = 'white';
  const nodes = model.getActiveDataset().nodes;
  function measure(repulsion, gravity) {
    const tree = model.growTree(nodes);
    for (let i = 0; i < 80; i++) model.relaxTree(tree, { repulsion, gravity });
    const [root, ...moves] = tree.points;
    assert.deepEqual([root.x, root.y, root.z], [0, 0, 0]);
    for (const p of moves) {
      assert.ok(p.y > p.parent.y);
      assert.ok(Math.hypot(p.x, p.y, p.z) < 1500);
    }
    const displacement = moves.reduce((sum, p) => sum + Math.hypot(p.x - p.home.x, p.z - p.home.z), 0);
    const spacing = moves.reduce((sum, p) => sum + Math.min(...tree.points
      .filter(q => q !== p).map(q => Math.hypot(q.x-p.x, q.y-p.y, q.z-p.z))), 0);
    return { displacement, spacing };
  }
  const baseline = measure(0, 0);
  const expanded = measure(100, 0);
  assert.ok(expanded.spacing > baseline.spacing);
  assert.ok(measure(100, 100).displacement < expanded.displacement);
  assert.deepEqual(measure(0, 100), baseline, 'gravity leaves undisturbed branches at home');
});

test('popular continuations stay vertical through rotation, elevation and strong forces', () => {
  model.state.color = 'white';
  const { nodes } = model.getActiveDataset();
  const tree = model.growTree(nodes);
  for (let i = 0; i < 80; i++) model.relaxTree(tree, { repulsion: 100, gravity: 100 });
  const camera = { ...model.state, yaw: 0.9, pitch: 0 };
  const view = model.projectTree(tree, 900, 600, camera);
  const raised = model.projectTree(tree, 900, 600, { ...camera, pitch: 0.5 });
  for (const [i, p] of tree.points.entries()) {
    assert.equal(p.y, p.node.ply * 80);
    assert.equal(view[i].sx, raised[i].sx);
    const replies = tree.points.filter(q => q.parent === p).sort((a,b) => b.node.games - a.node.games);
    if (!replies.length) continue;
    const main = replies[0];
    assert.equal(main.x, p.x);
    assert.equal(main.z, p.z);
    assert.equal(raised[tree.points.indexOf(main)].sx, raised[i].sx);
    for (const variation of replies.slice(1)) assert.notEqual(variation.x, p.x);
  }
});

test('spread and level spacing independently scale the planned tree', () => {
  model.state.color = 'black';
  const { nodes } = model.getActiveDataset();
  const regular = model.growTree(nodes);
  const wide = model.growTree(nodes, { branchSpread: 150, levelSpacing: 50 });
  for (const [i, p] of regular.points.entries()) {
    assert.equal(wide.points[i].y, p.y / 2);
    assert.ok(Math.abs(wide.points[i].x - 1.5 * p.x) < 1e-8);
    assert.ok(Math.abs(wide.points[i].z - 1.5 * p.z) < 1e-8);
  }
});
