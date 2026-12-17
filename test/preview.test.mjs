import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const preview = readFileSync(new URL('../scripts/preview.js', import.meta.url), 'utf8');

// Run the preview adapter with a minimal demo page.
async function load(settings, overrides = {}) {
  const values = new Map();
  const state = { color: 'white', zoom: 1, opening: null };
  const fields = { inputChessCom: { value: '' }, inputLichess: { value: '' } };
  const window = new EventTarget();
  let stored = settings;
  const context = {
    ...fields, window, state, Event, AbortController, analysis: undefined,
    pendingImport: null, submitSync: {}, repertoire: { imported: true },
    ...overrides,
    engineToggle: {}, options: new EventTarget(), openings: [], openingSelect: {},
    getActiveDataset: () => ({ nodes: [] }), requestedMinimum: 4, activateOpening() {}, draw3DTree() {},
    MutationObserver: class { observe() {} },
    console: { warn() {} },
    localStorage: { getItem: () => stored, setItem: (_, json) => { stored = json; } },
    document: {
      createElement: () => ({}), querySelectorAll: () => [],
      getElementById(id) {
        if (!values.has(id)) values.set(id, Object.assign(new EventTarget(), {
          busy: id === 'welcome', removeAttribute(name) { if (name === 'aria-busy') this.busy = false; },
          prepend() {}, click() { state.color = id.slice(4); },
          min: '2', max: '20', valueAsNumber: 20,
          dispatchEvent(event) { this.valueAsNumber = this.value; return EventTarget.prototype.dispatchEvent.call(this, event); },
        }));
        return values.get(id);
      },
    },
  };
  runInNewContext(preview, context);
  await new Promise(resolve => setImmediate(resolve));
  window.dispatchEvent(new Event('change'));
  return { settings: JSON.parse(stored), afterImport: context.afterImport, loadCachedGames: context.loadCachedGames,
    window, deleteGames: values.get('btn-delete-games'), byId: context.document.getElementById };
}

function mockStorage() {
  const entries = new Map();
  const db = {
    transaction() {
      const tx = { objectStore: () => ({
        get(key) {
          const request = { result: structuredClone(entries.get(key)) };
          queueMicrotask(() => request.onsuccess?.());
          return request;
        },
        put: (value, key) => entries.set(key, structuredClone(value)),
        clear: () => entries.clear(),
      }) };
      setImmediate(() => tx.oncomplete());
      return tx;
    },
  };
  const indexedDB = { open() {
    const request = { result: db };
    queueMicrotask(() => request.onsuccess());
    return request;
  } };
  return { entries, indexedDB };
}

test('startup stays busy until the saved repertoire is applied', async () => {
  const { entries, indexedDB } = mockStorage();
  entries.set('games-v1', { records: [{}] });
  const worker = Promise.withResolvers();
  let busyAtApply;
  const { byId } = await load(null, {
    indexedDB, runSync: () => worker.promise,
    applyRepertoire() { busyAtApply = byId('welcome').busy; },
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(byId('welcome').busy, true);
  assert.equal(byId('restore-status').textContent, 'Loading saved games…');
  worker.resolve({});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(busyAtApply, true);
  assert.equal(byId('welcome').busy, false);
});

test('empty, unavailable and invalid storage release the welcome screen', async () => {
  for (const mode of ['empty', 'unavailable', 'invalid']) {
    const { entries, indexedDB } = mockStorage();
    if (mode === 'invalid') entries.set('games-v1', { records: [{}] });
    const { byId } = await load(null, {
      indexedDB: mode === 'unavailable' ? undefined : indexedDB,
      runSync() { throw new Error('Invalid saved game'); },
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(byId('welcome').busy, false, mode);
  }
});

test('online sync saves separate histories and restores only the selected accounts', async () => {
  const { entries, indexedDB } = mockStorage();
  const { afterImport, loadCachedGames } = await load(null, { indexedDB, crypto });
  const input = { ccUser: 'Alice', liUser: 'Bob' };
  const records = [{ key: 'cc' }, { key: 'li' }];
  afterImport({ savedGames: { input, records, online: true } });
  assert.deepEqual(Array.from(await loadCachedGames(input)), records);
  assert.deepEqual(Array.from(await loadCachedGames({ ccUser: 'ALICE', liUser: 'Alice' })), records.slice(0, 1));
  afterImport({ savedGames: { input: { liUser: 'bob' }, records: records.slice(1), online: true } });
  assert.deepEqual(Array.from(await loadCachedGames(input)), records);
  assert.equal(entries.get('games-v1').records, undefined);
  assert.deepEqual(entries.get('games-v1').input, { liUser: 'bob' });
});

test('deleting local games requires confirmation and clears all histories and PGN data before reload', async () => {
  const { entries, indexedDB } = mockStorage();
  const { window, deleteGames } = await load(null, { indexedDB });
  for (const key of ['cc/alice', 'li/bob', 'games-v1']) entries.set(key, {});
  let reloads = 0;
  window.location = { reload() { reloads++; } };
  window.confirm = () => false;
  deleteGames.dispatchEvent(new Event('click'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(entries.size, 3);
  assert.equal(reloads, 0);
  window.confirm = () => true;
  deleteGames.dispatchEvent(new Event('click'));
  await new Promise(resolve => setImmediate(() => setImmediate(resolve)));
  assert.equal(entries.size, 0);
  assert.equal(reloads, 1);
});

test('the welcome screen restores usernames without starting analysis or selecting sample games', async () => {
  let clicks = 0;
  const { settings } = await load(JSON.stringify({
    users: { cc: 'Alice' }, color: 'black', deep: true, zoom: 3,
  }), { repertoire: {}, engineToggle: { click() { clicks++; } } });
  assert.equal(clicks, 0);
  assert.equal(settings.users.cc, 'Alice');
  assert.equal(settings.zoom, 3);
  assert.equal(settings.dataset, null);
});

test('preview restores valid preferences and bounds bad values even without IndexedDB', async () => {
  const { settings: saved } = await load(JSON.stringify({
    color: 'black', zoom: 4, pitch: 500, users: { cc: 'Alice', li: '<invalid>' },
    ranges: { 'depth-slider': 1000 }, requestedMinimum: -1,
  }));
  assert.equal(saved.color, 'black');
  assert.equal(saved.zoom, 4);
  assert.equal(saved.pitch, undefined);
  assert.equal(saved.requestedMinimum, 4);
  assert.equal(saved.ranges['depth-slider'], 20);
  assert.deepEqual(saved.users, { cc: 'Alice', li: '' });
  assert.deepEqual((await load(JSON.stringify(saved))).settings, saved);
  assert.equal((await load('{broken')).settings.color, 'white');
});
